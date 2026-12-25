import asyncio
import hashlib
import json
import math
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import yfinance as yf
from fastapi import HTTPException, Query, Response

from . import gemini
from .live import router

OZ_G = 31.1035  # grams in a troy ounce

# key: (main Yahoo futures symbol, label, price unit)
METALS = {
    "gold": ("GC=F", "Gold", "USD/oz"),
    "silver": ("SI=F", "Silver", "USD/oz"),
    "platinum": ("PL=F", "Platinum", "USD/oz"),
    "palladium": ("PA=F", "Palladium", "USD/oz"),
    "copper": ("HG=F", "Copper", "USD/lb"),
}
# If the main symbol fails (Yahoo sometimes rejects one request), the next one is tried so a rate never silently disappears.
ALT = {
    "gold": ["GC=F", "MGC=F", "XAUUSD=X"],
    "silver": ["SI=F", "XAGUSD=X"],
    "platinum": ["PL=F", "XPTUSD=X"],
    "palladium": ["PA=F"],
    "copper": ["HG=F"],
}
# Diamonds have no public live price. These listed companies only reflect diamond and jewellery demand.
PROXIES = [
    ("GOLDBEES.NS", "Gold BeES (India gold ETF)", "INR"),
    ("SILVERBEES.NS", "Silver BeES (India silver ETF)", "INR"),
    ("TITAN.NS", "Titan (Tanishq jewellery)", "INR"),
    ("AAL.L", "Anglo American (owns De Beers)", "GBp"),
    ("SIG", "Signet Jewelers (diamond retailer)", "USD"),
]

_full_cache: dict = {}
_over_cache: dict = {}
_ai_cache: dict = {}

SYSTEM = (
    "You are a commodities analyst. Use ONLY the price data and headlines provided. Never invent events, dates or numbers. "
    "For general drivers (US dollar, interest rates, central-bank buying, geopolitics, rupee, festival and wedding demand in India) "
    "speak in general terms unless a headline confirms it. Respond with valid JSON only. Education only, not financial advice."
)


def _f(x, nd=2):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(x) or math.isinf(x) else round(x, nd)


def _full(sym: str):
    hit = _full_cache.get(sym)
    if hit and time.time() - hit[0] < 900:
        return hit[1]
    try:
        df = yf.Ticker(sym).history(period="max", auto_adjust=False)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Price data error: {e}")
    if df is None or df.empty or len(df) < 30:
        raise HTTPException(502, f"No price data for {sym}")
    df = df.dropna(subset=["Close"])
    df.index = df.index.tz_localize(None).normalize()
    _full_cache[sym] = (time.time(), df)
    return df


def _safe_full(sym: str, tries: int = 3):
    for i in range(tries):
        try:
            return _full(sym)
        except HTTPException:
            time.sleep(0.5 * (i + 1))
    return None


def _pick(key: str):
    """The first symbol that works for this metal (with retries)."""
    for sym in ALT[key]:
        df = _safe_full(sym)
        if df is not None:
            return sym, df
    return None, None


def _live(sym: str):
    """Latest 15-minute bar: (price, UTC timestamp, exchange-local date). Free data can be ~10-15 min delayed."""
    try:
        df = yf.Ticker(sym).history(period="2d", interval="15m")
    except Exception:  # noqa: BLE001
        return None
    if df is None or df.empty:
        return None
    c = df["Close"].dropna()
    if c.empty:
        return None
    ts = c.index[-1]
    utc = ts.tz_convert("UTC") if ts.tzinfo else ts
    return float(c.iloc[-1]), utc.isoformat(), ts.date()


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


def _pc(c, days):
    return _f(c.iloc[-1] / c.iloc[-1 - days] - 1, 4) if len(c) > days else None


def _metal_row(key, sym, df, live, fx):
    _, label, unit = METALS[key]
    c = df["Close"]
    price, ts, prev = float(c.iloc[-1]), None, float(c.iloc[-2])
    if live:
        price, ts = live[0], live[1]
        prev = float(c.iloc[-2]) if live[2] == c.index[-1].date() else float(c.iloc[-1])
    last252 = c.tail(252)
    ath_i = c.idxmax()
    return {
        "key": key, "symbol": sym, "label": label, "unit": unit, "price": _f(price), "last_ts": ts or df.index[-1].isoformat(),
        "chg_1d": _f(price / prev - 1, 4), "chg_1w": _pc(c, 5), "chg_1m": _pc(c, 21), "chg_3m": _pc(c, 63),
        "chg_1y": _pc(c, 252), "ath": _f(c.max()), "ath_date": str(ath_i.date()), "from_ath": _f(price / float(c.max()) - 1, 4),
        "hi52": _f(last252.max()), "lo52": _f(last252.min()), "spark": [_f(x) for x in c.tail(30)],
    }


def _proxy(item):
    sym, label, cur = item
    try:
        c = yf.Ticker(sym).history(period="5d", interval="1d")["Close"].dropna()
    except Exception:  # noqa: BLE001
        return None
    if len(c) < 2:
        return None
    return {"symbol": sym, "label": label, "currency": cur, "price": _f(c.iloc[-1]), "chg_1d": _f(c.iloc[-1] / c.iloc[-2] - 1, 4)}


def _overview_sync():
    keys = list(METALS)

    def pick(k):
        sym, df = _pick(k)
        return k, sym, df, (_live(sym) if sym else None)

    with ThreadPoolExecutor(max_workers=8) as ex:
        picks = list(ex.map(pick, keys))  # keeps the order: gold first
        fx_df, fx_live = _safe_full("INR=X"), _live("INR=X")
        prox = list(ex.map(_proxy, PROXIES))
        news = list(ex.map(_news, ["GC=F", "SI=F"]))
    fx = None
    if fx_live:
        fx = fx_live[0]
    elif fx_df is not None:
        fx = float(fx_df["Close"].iloc[-1])
    metals = [_metal_row(k, sym, df, lv, fx) for k, sym, df, lv in picks if df is not None]
    seen, heads = set(), []
    for nl in news:
        for n in nl:
            if n["title"] not in seen:
                seen.add(n["title"])
                heads.append(n)
    heads.sort(key=lambda h: h["published"], reverse=True)
    gold = next((m for m in metals if m["key"] == "gold"), None)
    silver = next((m for m in metals if m["key"] == "silver"), None)
    ratio = _f(gold["price"] / silver["price"], 1) if gold and silver and silver["price"] else None
    return {"usdinr": _f(fx, 4), "metals": metals, "missing": [k for k in keys if k not in {m["key"] for m in metals}],
            "proxies": [p for p in prox if p], "headlines": heads[:10], "gold_silver_ratio": ratio}


async def _ai(data: dict):
    rows = [[m["label"], m["price"], m["chg_1d"], m["chg_1w"], m["chg_1m"], m["chg_3m"], m["chg_1y"], m["from_ath"]] for m in data["metals"]]
    heads = [[h["published"][:10], h["title"]] for h in data["headlines"]]
    key = hashlib.md5(json.dumps([rows, heads, data["usdinr"]]).encode()).hexdigest()
    hit = _ai_cache.get(key)
    if hit and (hit["a"] or time.time() - hit["t"] < 300):
        return hit["a"]
    prompt = (
        "Metals [name, USD price, 1-day, 1-week, 1-month, 3-month, 1-year change as decimals, distance from all-time high as decimal]:\n"
        f"{json.dumps(rows)}\nUSD/INR: {data['usdinr']}. Gold/silver ratio: {data['gold_silver_ratio']}.\n"
        f"Latest headlines [date, title]: {json.dumps(heads)}\n\n"
        "Return JSON with keys: mood (Bullish|Bearish|Mixed for gold and silver), summary (3 sentences on what is moving gold and silver now), "
        "drivers (array of 4 objects: factor, effect ('up'|'down'|'neutral'), detail (one sentence)), "
        "outlook_week (2 sentences, balanced, say what could make it rise AND fall), outlook_month (2 sentences), "
        "watch (array of 3 short strings: what to watch next), ratio_note (one sentence on the gold/silver ratio), "
        "india_note (2 sentences on how the rupee, festival and wedding demand and import costs affect rates for Indian buyers)."
    )
    try:
        a = await gemini.ask_json(prompt, SYSTEM)
    except Exception:  # noqa: BLE001
        a = None
    _ai_cache[key] = {"a": a, "t": time.time()}
    return a


@router.get("/api/metals")
async def metals_overview(response: Response):
    """Latest gold, silver, platinum, palladium and copper rates, USD/INR, diamond-demand proxies, news and AI commentary."""
    hit = _over_cache.get("o")
    # A result that is missing a metal is only kept for 15 seconds, so a one-off failure is retried almost immediately.
    ttl = 120 if hit and len(hit[1]["metals"]) == len(METALS) else 15
    if hit and time.time() - hit[0] < ttl:
        data = hit[1]
    else:
        data = await asyncio.to_thread(_overview_sync)
        if not data["metals"]:
            raise HTTPException(502, "Metal prices are unavailable right now. Try again shortly.")
        _over_cache["o"] = (time.time(), data)
    ai = await _ai(data)
    complete = len(data["metals"]) == len(METALS)
    response.headers["Cache-Control"] = "public, s-maxage=120, stale-while-revalidate=60" if complete else "no-store"
    return {**data, "ai": ai, "updated": datetime.now(timezone.utc).isoformat()}


RANGES = {"1m": 22, "3m": 66, "6m": 132, "1y": 252, "5y": 1260}


def _detail_sync(key: str, rng: str):
    _, label, unit = METALS[key]
    sym, df = _pick(key)
    if df is None:
        raise HTTPException(502, f"No price data for {label} right now. Try again shortly.")
    c = df["Close"]
    fx = _safe_full("INR=X")
    if rng == "max":
        s = c.resample("W").last().dropna()
    else:
        s = c.tail(RANGES.get(rng, 252))
    series = []
    fxs = fx["Close"].reindex(s.index, method="ffill") if fx is not None and unit == "USD/oz" else None
    for i, (d, v) in enumerate(s.items()):
        g = _f(float(v) / OZ_G * float(fxs.iloc[i]), 2) if fxs is not None and not math.isnan(float(fxs.iloc[i])) else None
        series.append({"d": str(d.date()), "c": _f(v), "g": g})

    r = c.pct_change().dropna()
    cut = c.index[-1] - __import__("pandas").Timedelta(days=3650)
    r10 = r[r.index >= cut]
    yearly = c.resample("YE").last().pct_change().dropna().tail(15)
    monthly = c.resample("ME").last().pct_change().dropna()
    m25 = monthly.tail(300)
    season = {str(k): {"avg": _f(v.mean(), 4), "win": _f((v > 0).mean(), 3), "n": int(len(v))} for k, v in m25.groupby(m25.index.month)}
    last252 = c.tail(252)
    streak, sign = 0, (1 if r.iloc[-1] >= 0 else -1)
    for x in r.iloc[::-1]:
        if (x >= 0) == (sign > 0):
            streak += 1
        else:
            break
    d = df.tail(31)
    prev = d["Close"].shift(1)
    rows = []
    for idx, (o, h, l, cl, pv) in zip(d.index[1:], zip(d["Open"][1:], d["High"][1:], d["Low"][1:], d["Close"][1:], prev[1:])):
        rows.append({"d": str(idx.date()), "o": _f(o), "h": _f(h), "l": _f(l), "c": _f(cl), "chg": _f(cl / pv - 1, 4)})
    ath_i = c.idxmax()
    stats = {
        "price": _f(c.iloc[-1]), "since": str(c.index[0].date()),
        "chg": {k: _pc(c, n) for k, n in (("1d", 1), ("1w", 5), ("1m", 21), ("3m", 63), ("6m", 126), ("1y", 252), ("3y", 756), ("5y", 1260))},
        "ath": _f(c.max()), "ath_date": str(ath_i.date()), "from_ath": _f(c.iloc[-1] / c.max() - 1, 4),
        "hi52": _f(last252.max()), "hi52_date": str(last252.idxmax().date()), "lo52": _f(last252.min()), "lo52_date": str(last252.idxmin().date()),
        "volatility": _f(r.tail(252).std() * math.sqrt(252), 4),
        "streak": {"days": streak, "dir": "up" if sign > 0 else "down"},
        "best_days": [{"d": str(i.date()), "chg": _f(v, 4)} for i, v in r10.nlargest(5).items()],
        "worst_days": [{"d": str(i.date()), "chg": _f(v, 4)} for i, v in r10.nsmallest(5).items()],
        "yearly": {str(i.year): _f(v, 4) for i, v in yearly.items()},
        "monthly": [{"m": str(i.date())[:7], "chg": _f(v, 4)} for i, v in monthly.tail(24).items()],
        "season": season,
    }
    return {"key": key, "label": label, "unit": unit, "range": rng, "series": series, "stats": stats, "rows": rows[::-1]}


@router.get("/api/metals/{key}")
async def metal_detail(response: Response, key: str, rng: str = Query("1y", alias="range")):
    """History, when it rose and fell, all-time high, yearly and monthly returns, seasonality and the last 30 trading days."""
    if key not in METALS:
        raise HTTPException(404, "Unknown metal")
    if rng not in (*RANGES, "max"):
        rng = "1y"
    data = await asyncio.to_thread(_detail_sync, key, rng)
    response.headers["Cache-Control"] = "public, s-maxage=300, stale-while-revalidate=120"
    return data
