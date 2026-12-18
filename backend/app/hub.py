import asyncio
import hashlib
import json
import math
import re
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import quote

import httpx
import pandas as pd
import yfinance as yf
from fastapi import HTTPException, Response

from . import gemini
from .live import router

# Each topic = live instruments + fresh headlines (Google News RSS) + an AI brief written from those headlines.
TOPICS = {
    "ai": {
        "title": "Tech & AI",
        "desc": "AI technology progress: new models and products, AI chips and data centres, big-tech AI spending, regulation, and what it means for the stocks riding AI.",
        "queries": ["artificial intelligence", "OpenAI Google Gemini Anthropic AI model", "Nvidia AI chips data centers", "AI regulation OR AI startups funding"],
        "symbols": [("NVDA", "NVIDIA", "$"), ("MSFT", "Microsoft", "$"), ("GOOGL", "Alphabet (Google)", "$"), ("AMD", "AMD", "$"), ("AVGO", "Broadcom", "$"),
                    ("PLTR", "Palantir", "$"), ("TSM", "TSMC", "$"), ("META", "Meta", "$"), ("AMZN", "Amazon", "$"), ("INFY.NS", "Infosys", "₹"), ("TCS.NS", "TCS", "₹")],
        "compare": {"mode": "basket", "name": "AI stocks (average)", "bench": ("^IXIC", "Nasdaq")},
    },
    "crypto": {
        "title": "Crypto",
        "desc": "Cryptocurrency markets: Bitcoin, Ethereum and major coins, ETF flows, regulation, adoption and risk sentiment.",
        "queries": ["bitcoin price", "ethereum crypto market", "crypto regulation OR crypto ETF"],
        "symbols": [("BTC-USD", "Bitcoin", "$"), ("ETH-USD", "Ethereum", "$"), ("SOL-USD", "Solana", "$"), ("XRP-USD", "XRP", "$"), ("BNB-USD", "BNB", "$"),
                    ("DOGE-USD", "Dogecoin", "$"), ("ADA-USD", "Cardano", "$")],
        "compare": {"mode": "each", "symbols": [("BTC-USD", "Bitcoin"), ("ETH-USD", "Ethereum"), ("SOL-USD", "Solana")]},
    },
    "economy": {
        "title": "Economy",
        "desc": "The macro backdrop: interest rates, inflation, central banks (RBI and the US Fed), the rupee and dollar, bond yields, oil and growth.",
        "queries": ["RBI interest rate inflation India economy", "Federal Reserve inflation US economy", "rupee dollar bond yields"],
        "symbols": [("INR=X", "USD / INR", "₹"), ("DX-Y.NYB", "US Dollar index", ""), ("^TNX", "US 10Y yield (%)", ""), ("^IRX", "US 3M yield (%)", ""),
                    ("^INDIAVIX", "India VIX", ""), ("^VIX", "US VIX", ""), ("CL=F", "Crude oil", "$"), ("GC=F", "Gold", "$")],
        "compare": None,
    },
    "world": {
        "title": "World Markets",
        "desc": "Global stock indices across the US, Europe, Asia and India, and what is driving risk appetite worldwide.",
        "queries": ["stock markets Asia Europe Wall Street", "global markets stocks today"],
        "symbols": [("^GSPC", "S&P 500", ""), ("^IXIC", "Nasdaq", ""), ("^DJI", "Dow Jones", ""), ("^FTSE", "FTSE 100 (UK)", ""), ("^GDAXI", "DAX (Germany)", ""),
                    ("^FCHI", "CAC 40 (France)", ""), ("^N225", "Nikkei 225 (Japan)", ""), ("^HSI", "Hang Seng (HK)", ""), ("000001.SS", "Shanghai", ""),
                    ("^AXJO", "ASX 200 (Australia)", ""), ("^NSEI", "Nifty 50", ""), ("^BSESN", "Sensex", "")],
        "compare": None,
    },
    "sectors": {
        "title": "Sectors",
        "desc": "Which sectors are leading and lagging in India and the US (banks, IT, pharma, auto, energy and more) and where money is rotating.",
        "queries": ["Nifty sector rally IT banking pharma auto", "sector rotation stocks"],
        "symbols": [("^NSEBANK", "Nifty Bank", ""), ("^CNXIT", "Nifty IT", ""), ("^CNXPHARMA", "Nifty Pharma", ""), ("^CNXAUTO", "Nifty Auto", ""),
                    ("^CNXFMCG", "Nifty FMCG", ""), ("^CNXMETAL", "Nifty Metal", ""), ("^CNXENERGY", "Nifty Energy", ""), ("^CNXREALTY", "Nifty Realty", ""),
                    ("XLK", "US Tech", "$"), ("XLF", "US Financials", "$"), ("XLE", "US Energy", "$"), ("XLV", "US Health care", "$"), ("XLY", "US Consumer disc.", "$"),
                    ("XLP", "US Consumer staples", "$"), ("XLI", "US Industrials", "$"), ("XLU", "US Utilities", "$"), ("XLB", "US Materials", "$"),
                    ("XLRE", "US Real estate", "$"), ("XLC", "US Communication", "$")],
        "compare": None,
    },
}

_cache: dict = {}
_ai_cache: dict = {}

SYSTEM = (
    "You are a markets and technology analyst writing a briefing for retail investors. Use ONLY the instrument data and headlines "
    "provided. Never invent events, numbers or dates. If the headlines are thin, say so. Be balanced: include risks. "
    "Respond with valid JSON only. Education only, not financial advice."
)


def _clean(c: pd.Series) -> pd.Series:
    idx = pd.DatetimeIndex(c.index)
    if idx.tz is not None:
        idx = idx.tz_localize(None)
    c = pd.Series(c.values, index=idx.normalize())
    return c[~c.index.duplicated(keep="last")]


def _hist1y(sym: str):
    try:
        df = yf.Ticker(sym).history(period="1y", auto_adjust=True)
    except Exception:  # noqa: BLE001
        return None
    if df is None or df.empty:
        return None
    c = df["Close"].dropna()
    return _clean(c) if len(c) >= 10 else None


def _r(x, nd=4):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(x) or math.isinf(x) else round(x, nd)


def _tile(item, c: pd.Series):
    sym, name, unit = item

    def ago(days):
        s = c[: c.index[-1] - pd.Timedelta(days=days)]
        return None if s.empty else _r(c.iloc[-1] / float(s.iloc[-1]) - 1)

    last = float(c.iloc[-1])
    return {
        "symbol": sym, "name": name, "unit": unit, "price": _r(last, 4 if last < 10 else 2),
        "chg_1d": _r(c.iloc[-1] / c.iloc[-2] - 1), "chg_1w": ago(7), "chg_1m": ago(30), "chg_3m": ago(91), "chg_1y": ago(364),
        "ytd": _r(c.iloc[-1] / float(c[c.index.year == c.index[-1].year].iloc[0]) - 1),
        "from_high": _r(last / float(c.max()) - 1), "spark": [_r(x, 4) for x in c.tail(30)],
        "as_of": str(c.index[-1].date()),
    }


def _compare(cfg, hist):
    spec = cfg.get("compare")
    if not spec:
        return None
    if spec["mode"] == "basket":
        cols = {s: hist[s] for s, _, _ in cfg["symbols"] if s in hist}
        bench = _hist1y(spec["bench"][0])
        if bench is None or len(cols) < 2:
            return None
        cols["__b"] = bench
        df = pd.concat(cols, axis=1).dropna()
        if len(df) < 30:
            return None
        reb = df / df.iloc[0] * 100
        out = pd.DataFrame({spec["name"]: reb.drop(columns="__b").mean(axis=1), spec["bench"][1]: reb["__b"]})
    else:
        cols = {n: hist[s] for s, n in spec["symbols"] if s in hist}
        if len(cols) < 2:
            return None
        df = pd.concat(cols, axis=1).dropna()
        if len(df) < 30:
            return None
        out = df / df.iloc[0] * 100
    out = out.resample("W").last().dropna()
    return {"dates": [str(i.date()) for i in out.index],
            "lines": [{"name": c, "values": [round(float(v), 1) for v in out[c]]} for c in out.columns]}


async def _rss(client: httpx.AsyncClient, q: str):
    url = f"https://news.google.com/rss/search?q={quote(q + ' when:2d')}&hl=en-IN&gl=IN&ceid=IN:en"
    try:
        r = await client.get(url)
        r.raise_for_status()
        root = ET.fromstring(r.text)
    except Exception:  # noqa: BLE001
        return []
    out = []
    for it in root.iter("item"):
        title = (it.findtext("title") or "").strip()
        src = (it.findtext("source") or "").strip()
        if src and title.endswith(" - " + src):
            title = title[: -len(src) - 3]
        try:
            dt = parsedate_to_datetime(it.findtext("pubDate")).astimezone(timezone.utc)
        except Exception:  # noqa: BLE001
            dt = None
        if title:
            out.append({"title": title, "source": src, "url": (it.findtext("link") or "").strip(), "dt": dt})
    return out


def _yf_news(sym: str):
    try:
        raw = yf.Ticker(sym).news or []
    except Exception:  # noqa: BLE001
        return []
    out = []
    for it in raw:
        c = it.get("content") if isinstance(it.get("content"), dict) else {}
        title = c.get("title") or it.get("title")
        if not title:
            continue
        try:
            dt = datetime.fromisoformat((c.get("pubDate") or "").replace("Z", "+00:00"))
        except ValueError:
            dt = None
        out.append({"title": title, "source": (c.get("provider") or {}).get("displayName", it.get("publisher", "")),
                    "url": (c.get("canonicalUrl") or {}).get("url") or it.get("link", ""), "dt": dt})
    return out


async def _headlines(cfg):
    async with httpx.AsyncClient(timeout=8, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 StockOracle"}) as client:
        lists = await asyncio.gather(*[_rss(client, q) for q in cfg["queries"]])
    items = [x for lst in lists for x in lst]
    if not items:
        for lst in await asyncio.gather(*[asyncio.to_thread(_yf_news, s[0]) for s in cfg["symbols"][:3]]):
            items += lst
    now = datetime.now(timezone.utc)
    seen, out = set(), []
    for h in sorted(items, key=lambda x: x["dt"] or datetime.min.replace(tzinfo=timezone.utc), reverse=True):
        k = re.sub(r"[^a-z0-9]", "", h["title"].lower())[:60]
        if k in seen:
            continue
        seen.add(k)
        out.append({"title": h["title"], "source": h["source"], "url": h["url"],
                    "published": h["dt"].isoformat() if h["dt"] else "", "age_min": int((now - h["dt"]).total_seconds() // 60) if h["dt"] else None})
    return out[:30]


async def _brief(topic, cfg, tiles, heads):
    rows = [[t["symbol"], t["name"], t["chg_1d"], t["chg_1m"], t["chg_1y"]] for t in tiles]
    hs = [[i, h["age_min"], h["source"], h["title"]] for i, h in enumerate(heads[:20])]
    key = hashlib.md5(json.dumps([topic, [h[3] for h in hs], [r[2] for r in rows]]).encode()).hexdigest()
    hit = _ai_cache.get(key)
    if hit and (hit["a"] or time.time() - hit["t"] < 300):
        return hit["a"]
    prompt = (
        f"Topic: {cfg['title']}. Focus: {cfg['desc']}\n"
        f"Instruments [symbol, name, 1-day, 1-month, 1-year change as decimals]: {json.dumps(rows)}\n"
        f"Latest headlines from the last 2 days [id, age in minutes, source, title]: {json.dumps(hs)}\n\n"
        "Return JSON with keys: headline (max 14 words: the biggest story right now), mood (Bullish|Bearish|Mixed), "
        "summary (3 sentences on what is happening), "
        "key_developments (array of 5 objects: title, detail (1-2 sentences), impact (positive|negative|neutral), headline_ids (array of ints)), "
        "themes (array of 4 objects: name, momentum (rising|steady|fading), detail (one sentence)), "
        "investor_note (2 sentences on what this means for investors), "
        "watchlist (array of up to 5 objects: symbol (from the instruments), view (up|down|neutral), reason (one sentence)), "
        "risks (array of 3 short strings), outlook (2 balanced sentences)."
    )
    try:
        a = await gemini.ask_json(prompt, SYSTEM)
    except Exception:  # noqa: BLE001
        a = None
    _ai_cache[key] = {"a": a, "t": time.time()}
    return a


@router.get("/api/hub/{topic}")
async def hub(response: Response, topic: str):
    """Live instruments, latest headlines and an AI briefing for one topic: ai, crypto, economy, world or sectors."""
    cfg = TOPICS.get(topic)
    if not cfg:
        raise HTTPException(404, "Unknown topic")
    hit = _cache.get(topic)
    if hit and time.time() - hit[0] < 180:
        data = hit[1]
    else:
        def work():
            with ThreadPoolExecutor(max_workers=8) as ex:
                cs = list(ex.map(lambda it: _hist1y(it[0]), cfg["symbols"]))
            tiles, hist = [], {}
            for it, c in zip(cfg["symbols"], cs):
                if c is None or len(c) < 10:
                    continue
                hist[it[0]] = c
                tiles.append(_tile(it, c))
            return tiles, _compare(cfg, hist)

        (tiles, compare), heads = await asyncio.gather(asyncio.to_thread(work), _headlines(cfg))
        if not tiles and not heads:
            raise HTTPException(502, "Data is unavailable right now. Try again shortly.")
        data = {"tiles": tiles, "compare": compare, "headlines": heads}
        _cache[topic] = (time.time(), data)
    ai = await _brief(topic, cfg, data["tiles"], data["headlines"])
    response.headers["Cache-Control"] = "public, s-maxage=180, stale-while-revalidate=60"
    return {"topic": topic, "title": cfg["title"], **data, "ai": ai, "updated": datetime.now(timezone.utc).isoformat()}
