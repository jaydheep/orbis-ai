import asyncio
import json
import math
import os
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import yfinance as yf
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from . import admin as admin_mod
from . import buy as buy_mod
from . import gemini
from .indicators import forecast, history_points, score, summarize
from .live import router as live_router
from .universe import UNIVERSE, currency_for, name_for

load_dotenv()

app = FastAPI(title="Orbis API")
origins = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",")]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"])
app.include_router(live_router)


@app.middleware("http")
async def _tracker(request: Request, call_next):
    """Owner analytics: counts requests, errors, latency, visitors and Gemini calls per API path."""
    t0 = time.time()
    tok = admin_mod.CURRENT.set(request.url.path)
    try:
        resp = await call_next(request)
    except Exception as e:  # noqa: BLE001
        admin_mod.track(request, 500, (time.time() - t0) * 1000, repr(e))
        raise
    finally:
        admin_mod.CURRENT.reset(tok)
    admin_mod.track(request, resp.status_code, (time.time() - t0) * 1000)
    return resp


_hist_cache: dict = {}
_scan_cache: dict = {}
_rows_cache: dict = {}

SYSTEM = (
    "You are a senior quantitative equity analyst. You receive full-history statistics, the latest trading sessions "
    "and recent news headlines for a stock, and produce a forward-looking outlook. Be specific, balanced and honest "
    "about uncertainty. Never invent news that was not provided. "
    "Respond with valid JSON only, exactly matching the requested schema. This is for education, not financial advice."
)


def fetch_history(symbol: str):
    key = symbol.upper()
    hit = _hist_cache.get(key)
    if hit and time.time() - hit[0] < 3600:
        return hit[1]
    try:
        df = yf.Ticker(key).history(period="max", auto_adjust=True)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"Market data error: {e}")
    if df is None or df.empty or len(df) < 120:
        raise HTTPException(404, f"Not enough price history for '{symbol}'. Use a Yahoo Finance symbol, e.g. TCS.NS or AAPL.")
    _hist_cache[key] = (time.time(), df)
    return df


def fetch_news(symbol: str) -> list[dict]:
    try:
        raw = yf.Ticker(symbol.upper()).news or []
    except Exception:  # noqa: BLE001
        return []
    out = []
    for it in raw:
        c = it.get("content") if isinstance(it.get("content"), dict) else None
        if c:
            title = c.get("title")
            summary = c.get("summary") or ""
            published = c.get("pubDate") or ""
            source = (c.get("provider") or {}).get("displayName", "")
            url = (c.get("canonicalUrl") or {}).get("url") or (c.get("clickThroughUrl") or {}).get("url") or ""
        else:
            title = it.get("title")
            summary = ""
            source = it.get("publisher", "")
            url = it.get("link", "")
            t = it.get("providerPublishTime")
            published = datetime.fromtimestamp(t, timezone.utc).isoformat() if t else ""
        if title:
            out.append({"title": title, "summary": summary[:300], "source": source, "published": published, "url": url})
    return out[:12]


def _num(x, nd=2):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(x) or math.isinf(x) else round(x, nd)


def daily_rows(df, limit: int = 0) -> list[dict]:
    """Every trading day, newest first: open, high, low, close, volume, change vs previous close."""
    d = df[["Open", "High", "Low", "Close", "Volume"]].dropna(subset=["Close"]).copy()
    d["chg"] = d["Close"] / d["Close"].shift(1) - 1
    d = d.iloc[::-1]
    if limit:
        d = d.head(limit)
    rows = []
    for idx, (o, h, l, c, v, chg) in zip(d.index, d[["Open", "High", "Low", "Close", "Volume", "chg"]].itertuples(index=False)):
        rows.append({"d": str(idx.date()), "o": _num(o), "h": _num(h), "l": _num(l), "c": _num(c),
                     "v": int(v) if v == v else 0, "chg": _num(chg, 4)})
    return rows


def today_snapshot(df) -> dict:
    d = df.dropna(subset=["Close"])
    last, prev = d.iloc[-1], d.iloc[-2]
    o, h, l, c, pc = float(last["Open"]), float(last["High"]), float(last["Low"]), float(last["Close"]), float(prev["Close"])
    avg_vol = float(d["Volume"].tail(21).iloc[:-1].mean() or 0)
    vol = float(last["Volume"] or 0)
    last_date = d.index[-1].date()
    return {
        "date": str(last_date),
        "is_today": last_date == datetime.now(timezone.utc).date(),
        "open": _num(o), "high": _num(h), "low": _num(l), "close": _num(c), "prev_close": _num(pc),
        "change": _num(c - pc), "change_pct": _num(c / pc - 1, 4),
        "gap_pct": _num(o / pc - 1, 4), "range_pct": _num((h - l) / l, 4) if l else None,
        "close_position": _num((c - l) / (h - l), 3) if h > l else 0.5,
        "volume": int(vol), "avg_volume_20d": int(avg_vol), "volume_ratio": _num(vol / avg_vol, 2) if avg_vol else None,
        "candle": "green" if c >= o else "red",
    }


@app.get("/api/health")
def health():
    return {"ok": True, "gemini": bool(os.getenv("GEMINI_API_KEY"))}


@app.get("/api/daily/{symbol}")
async def daily(symbol: str, days: int = 90):
    """Day-by-day open/high/low/close list. days=0 returns the complete history."""
    df = await asyncio.to_thread(fetch_history, symbol)
    rows = daily_rows(df, max(0, days))
    return {"symbol": symbol.upper(), "count": len(rows), "rows": rows}


@app.get("/api/analyze/{symbol}")
async def analyze(symbol: str):
    df, news = await asyncio.gather(asyncio.to_thread(fetch_history, symbol), asyncio.to_thread(fetch_news, symbol))
    stats = summarize(df)
    sc = score(stats)
    cur = currency_for(symbol)
    name = name_for(symbol)
    today = today_snapshot(df)
    recent = daily_rows(df, 10)
    news_text = "\n".join(
        f"[{i}] {n['published'][:10]} | {n['source']} | {n['title']} | {n['summary']}" for i, n in enumerate(news)
    ) or "No recent news available."
    prompt = (
        f"Stock: {name} ({symbol.upper()}), currency {cur}.\n"
        f"Full-history statistics (returns as decimals, e.g. 0.12 = 12%):\n{json.dumps(stats)}\n"
        f"Rule-based technical score (-100..100): {sc}\n"
        f"Latest session: {json.dumps(today)}\n"
        f"Last 10 sessions, newest first (o,h,l,c,v,chg): {json.dumps(recent)}\n"
        f"Recent news (id | date | source | title | summary):\n{news_text}\n\n"
        "Return JSON with keys: outlook (bullish|bearish|neutral), confidence (0-100 integer), "
        "probability_up (0-100 integer, chance the price is higher in 3-6 months), "
        "probability_down (0-100 integer, = 100 - probability_up), horizon (string, e.g. '3-6 months'), "
        "target_low (number in the stock currency), target_high (number), "
        "situation_now (3 plain sentences: what is happening right now, using the latest session, the trend and the news), "
        "summary (2-3 sentences), drivers (array of 3-4 short strings), risks (array of 3 short strings), "
        "history_insight (1-2 sentences on what the long history says), entry_zone (short string), "
        "future_scope (2 sentences on the future potential), "
        "catalysts_up (array of 3 short strings: things that could push the price UP), "
        "catalysts_down (array of 3 short strings: things that could push the price DOWN), "
        "sentiment (positive|negative|mixed, overall news sentiment), "
        "news_impact (array of {id: integer matching the news id, effect: positive|negative|neutral, "
        "why: one short sentence on how it can move the stock}) covering every news id. "
        "Use only the news given. If there is no news, return an empty news_impact and say so in situation_now."
    )
    ai, ai_error = None, None
    try:
        ai = await gemini.ask_json(prompt, SYSTEM)
    except gemini.GeminiError as e:
        ai_error = str(e)

    impact = {}
    if ai and isinstance(ai.get("news_impact"), list):
        impact = {x.get("id"): x for x in ai["news_impact"] if isinstance(x, dict)}
    for i, n in enumerate(news):
        im = impact.get(i) or {}
        n["id"], n["effect"], n["why"] = i, im.get("effect"), im.get("why")

    return {
        "symbol": symbol.upper(), "name": name, "currency": cur, "price": stats["price"],
        "score": sc, "stats": stats, "today": today, "news": news,
        "history": history_points(df), "forecast": forecast(df),
        "ai": ai, "ai_error": ai_error,
    }


def _row(symbol: str, name: str):
    try:
        s = summarize(fetch_history(symbol))
    except Exception:  # noqa: BLE001
        return None
    return {"symbol": symbol, "name": name, "currency": currency_for(symbol), "price": s["price"],
            "score": score(s), "ret_1m": s["ret_1m"], "ret_3m": s["ret_3m"], "ret_1y": s["ret_1y"],
            "cagr": s["cagr"], "rsi14": s["rsi14"], "years": s["years_of_history"],
            "pct_from_ath": s["pct_from_ath"]}


async def get_rows(market: str):
    hit = _rows_cache.get(market)
    if hit and time.time() - hit[0] < 1200:
        return hit[1]

    def collect():
        with ThreadPoolExecutor(max_workers=8) as ex:
            return [r for r in ex.map(lambda kv: _row(*kv), UNIVERSE[market].items()) if r]

    rows = await asyncio.to_thread(collect)
    if not rows:
        raise HTTPException(502, "Could not load market data right now. Try again shortly.")
    _rows_cache[market] = (time.time(), rows)
    return rows


@app.get("/api/buy")
async def buy_stocks(response: Response, market: str = "IN"):
    """Best stocks to buy, researched with Gemini + Google Search grounding (live news).

    Research runs once per checkpoint (open+30min, then hourly, then close). The response is also marked
    cacheable so Vercel's CDN can serve it to everyone until the next checkpoint without waking the function.
    """
    market = market.upper()
    if market not in UNIVERSE:
        raise HTTPException(400, "market must be IN or US")
    result = await buy_mod.run(market, get_rows, fetch_history, fetch_news)
    ttl = min(buy_mod.seconds_left(result), 172800)
    if result.get("grounded") and ttl > 0:
        response.headers["Cache-Control"] = f"public, s-maxage={ttl}, stale-while-revalidate=120"
    else:
        response.headers["Cache-Control"] = "no-store"
    return result


@app.get("/api/scan")
async def scan(market: str = "IN"):
    market = market.upper()
    if market not in UNIVERSE:
        raise HTTPException(400, "market must be IN or US")
    hit = _scan_cache.get(market)
    if hit and time.time() - hit[0] < 1200:
        return hit[1]

    rows = await get_rows(market)
    by_sym = {r["symbol"]: r for r in rows}
    ranked = sorted(rows, key=lambda r: r["score"], reverse=True)

    prompt = (
        f"Market: {'India NSE' if market == 'IN' else 'US'}. Each row is a stock with full-history-derived stats "
        "(returns as decimals):\n" + json.dumps(rows) + "\n\n"
        "Pick the 5 stocks most likely to rise over the next 3-6 months, the 5 most likely to fall or underperform, "
        "and 4 that are trending right now. Return JSON: {\"mood\": one-sentence market mood, "
        "\"bullish\": [{\"symbol\", \"expected_move_pct\": number, \"confidence\": 0-100, \"reason\": short}], "
        "\"bearish\": [same shape, expected_move_pct negative], \"trending\": [{\"symbol\", \"note\": short}]}. "
        "Use only symbols from the rows."
    )
    ai_used, ai_error, picks = True, None, None
    try:
        picks = await gemini.ask_json(prompt, SYSTEM)
    except gemini.GeminiError as e:
        ai_used, ai_error = False, str(e)

    def enrich(items, fallback):
        out = []
        for it in items or []:
            base = by_sym.get(it.get("symbol"))
            if base:
                out.append({**base, **{k: v for k, v in it.items() if k != "symbol"}})
        return out or fallback

    def local(r, bull):
        return {**r, "expected_move_pct": round(r["score"] / 6, 1), "confidence": min(90, 40 + abs(r["score"]) // 2),
                "reason": ("Uptrend above key averages with positive momentum." if bull
                           else "Weak trend below key averages with fading momentum.")}

    picks = picks or {}
    result = {
        "market": market, "ai_used": ai_used, "ai_error": ai_error,
        "mood": picks.get("mood") or "Rule-based view (add a Gemini key for AI commentary).",
        "bullish": enrich(picks.get("bullish"), [local(r, True) for r in ranked[:5]]),
        "bearish": enrich(picks.get("bearish"), [local(r, False) for r in ranked[-5:][::-1]]),
        "trending": enrich(picks.get("trending"),
                           [{**r, "note": "Strong 1-month move"} for r in
                            sorted(rows, key=lambda r: abs(r["ret_1m"] or 0), reverse=True)[:4]]),
        "table": ranked,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
    _scan_cache[market] = (time.time(), result)
    return result
