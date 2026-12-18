import asyncio
import hashlib
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import yfinance as yf
from fastapi import HTTPException, Response

from . import gemini
from .live import router
from .universe import UNIVERSE

# Macro drivers that move whole markets: oil, gold, currency, yields, fear index.
MACRO = {
    "IN": [("^NSEI", "Nifty 50", ""), ("CL=F", "Crude oil (WTI)", "$"), ("BZ=F", "Brent crude", "$"), ("GC=F", "Gold", "$"),
           ("INR=X", "USD / INR", "₹"), ("^TNX", "US 10Y yield", "%"), ("^VIX", "Fear index (VIX)", "")],
    "US": [("^GSPC", "S&P 500", ""), ("CL=F", "Crude oil (WTI)", "$"), ("BZ=F", "Brent crude", "$"), ("GC=F", "Gold", "$"),
           ("DX-Y.NYB", "US Dollar index", ""), ("^TNX", "US 10Y yield", "%"), ("^VIX", "Fear index (VIX)", "")],
}
NEWS_SYMS = {"IN": ["^NSEI", "CL=F", "GC=F"], "US": ["^GSPC", "CL=F", "GC=F"]}
KEYWORDS = re.compile(
    r"\b(war|attack|missile|strike|ceasefire|sanctions?|tariffs?|opec|crude|oil|gold|inflation|rate cuts?|rate hikes?|fed|rbi|"
    r"recession|budget|default|conflict|israel|iran|russia|ukraine|china|taiwan|shutdown|rupee|dollar|yield|election)\b", re.I)

_raw: dict = {}
_assess: dict = {}

SYSTEM = (
    "You are a macro and markets analyst. Use ONLY the data given (price moves and headlines). Never invent events. "
    "Explain how macro events (war, oil, gold, rates, currency) can move the listed stocks. Respond with valid JSON only. "
    "Education only, not financial advice."
)


def _news(sym: str):
    try:
        raw = yf.Ticker(sym).news or []
    except Exception:  # noqa: BLE001
        return []
    out = []
    for it in raw:
        c = it.get("content") if isinstance(it.get("content"), dict) else None
        if c:
            title, published = c.get("title"), c.get("pubDate") or ""
            source = (c.get("provider") or {}).get("displayName", "")
            url = (c.get("canonicalUrl") or {}).get("url") or (c.get("clickThroughUrl") or {}).get("url") or ""
        else:
            title, source, url = it.get("title"), it.get("publisher", ""), it.get("link", "")
            t = it.get("providerPublishTime")
            published = datetime.fromtimestamp(t, timezone.utc).isoformat() if t else ""
        if title:
            out.append({"title": title, "source": source, "published": published, "url": url})
    return out


def _tile(sym, label, unit):
    try:
        c = yf.Ticker(sym).history(period="5d", interval="1d")["Close"].dropna()
    except Exception:  # noqa: BLE001
        return None
    if len(c) < 2:
        return None
    return {"symbol": sym, "label": label, "unit": unit, "price": round(float(c.iloc[-1]), 2), "chg": round(float(c.iloc[-1] / c.iloc[-2] - 1), 4)}


async def _collect(market: str):
    hit = _raw.get(market)
    if hit and time.time() - hit[0] < 300:
        return hit[1]

    def work():
        with ThreadPoolExecutor(max_workers=8) as ex:
            tiles = list(ex.map(lambda t: _tile(*t), MACRO[market]))
            news = list(ex.map(_news, NEWS_SYMS[market]))
        return [t for t in tiles if t], news

    tiles, news_lists = await asyncio.to_thread(work)
    now = datetime.now(timezone.utc)
    seen, heads = set(), []
    for nl in news_lists:
        for n in nl:
            if n["title"] in seen:
                continue
            seen.add(n["title"])
            try:
                age = int((now - datetime.fromisoformat(n["published"].replace("Z", "+00:00"))).total_seconds() // 60)
            except ValueError:
                age = None
            heads.append({**n, "age_min": age, "flag": bool(KEYWORDS.search(n["title"]))})
    heads.sort(key=lambda h: h["age_min"] if h["age_min"] is not None else 10**9)
    data = {"tiles": tiles, "headlines": heads[:15]}
    _raw[market] = (time.time(), data)
    return data


async def _assessment(market: str, data: dict):
    names = ", ".join(f"{s} ({n})" for s, n in UNIVERSE[market].items())
    tiles = [[t["label"], t["price"], t["chg"]] for t in data["tiles"]]
    heads = [[i, h["age_min"], h["title"]] for i, h in enumerate(data["headlines"])]
    key = hashlib.md5(json.dumps([market, tiles, [h[2] for h in heads]]).encode()).hexdigest()
    hit = _assess.get(key)
    if hit and (hit["a"] or time.time() - hit["t"] < 300):
        return hit["a"]
    prompt = (
        f"Market: {'India NSE' if market == 'IN' else 'US'}. Tracked stocks: {names}.\n"
        f"Macro tiles [name, price, 1-day change as decimal]: {json.dumps(tiles)}\n"
        f"Latest headlines [id, age in minutes, title]: {json.dumps(heads)}\n\n"
        "Think about how macro events such as war or conflict, crude oil moves, gold moves, interest rates, the currency and "
        "the fear index affect these stocks and the broad market. Return JSON with keys: mood (Risk-on|Risk-off|Mixed), "
        "summary (2 sentences), alert (none|watch|high: high only if a clearly market-moving event is in the headlines), "
        "impacts (array of up to 4 objects: trigger (short, e.g. 'Crude oil up 3%' or 'War escalation'), "
        "headline_ids (array of ints, may be empty), effect (one sentence on how markets and sectors react), "
        "up (array of tracked symbols likely to benefit), down (array of tracked symbols likely to suffer), "
        "confidence (0-100 integer)). Use only symbols from the tracked list."
    )
    try:
        a = await gemini.ask_json(prompt, SYSTEM)
    except Exception:  # noqa: BLE001
        a = None
    _assess[key] = {"a": a, "t": time.time()}
    return a


@router.get("/api/pulse")
async def pulse(response: Response, market: str = "IN"):
    """Macro radar: oil, gold, currency, yields, fear index, market-moving headlines and AI impact on the tracked stocks."""
    market = market.upper()
    if market not in MACRO:
        raise HTTPException(400, "market must be IN or US")
    data = await _collect(market)
    if not data["tiles"] and not data["headlines"]:
        raise HTTPException(502, "Macro data is unavailable right now. Try again shortly.")
    flagged = [h for h in data["headlines"] if h["flag"] and h["age_min"] is not None and h["age_min"] <= 360]
    assessment = await _assessment(market, data)
    response.headers["Cache-Control"] = "public, s-maxage=300, stale-while-revalidate=120"
    return {"market": market, "now": datetime.now(timezone.utc).isoformat(), "tiles": data["tiles"],
            "headlines": data["headlines"], "breaking": bool(flagged),
            "breaking_since": flagged[0]["published"] if flagged else None, "assessment": assessment}
