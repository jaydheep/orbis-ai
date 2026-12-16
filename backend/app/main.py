import asyncio
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import yfinance as yf
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from . import gemini
from .indicators import forecast, history_points, score, summarize
from .universe import UNIVERSE, currency_for, name_for

load_dotenv()

app = FastAPI(title="StockOracle AI")
origins = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",")]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"])

_hist_cache: dict = {}
_scan_cache: dict = {}

SYSTEM = (
    "You are a senior quantitative equity analyst. You receive full-history statistics for stocks and "
    "produce a forward-looking outlook. Be specific, balanced and honest about uncertainty. "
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


@app.get("/api/health")
def health():
    return {"ok": True, "gemini": bool(os.getenv("GEMINI_API_KEY"))}


@app.get("/api/analyze/{symbol}")
async def analyze(symbol: str):
    df = await asyncio.to_thread(fetch_history, symbol)
    stats = summarize(df)
    sc = score(stats)
    cur = currency_for(symbol)
    name = name_for(symbol)
    prompt = (
        f"Stock: {name} ({symbol.upper()}), currency {cur}.\n"
        f"Full-history statistics (returns as decimals, e.g. 0.12 = 12%):\n{json.dumps(stats)}\n"
        f"Rule-based technical score (-100..100): {sc}\n\n"
        "Return JSON with keys: outlook (bullish|bearish|neutral), confidence (0-100 integer), "
        "horizon (string, e.g. '3-6 months'), target_low (number in the stock currency), target_high (number), "
        "summary (2-3 sentences), drivers (array of 3-4 short strings), risks (array of 3 short strings), "
        "history_insight (1-2 sentences on what the long history says), entry_zone (short string)."
    )
    ai, ai_error = None, None
    try:
        ai = await gemini.ask_json(prompt, SYSTEM)
    except gemini.GeminiError as e:
        ai_error = str(e)
    return {
        "symbol": symbol.upper(), "name": name, "currency": cur, "price": stats["price"],
        "score": sc, "stats": stats, "history": history_points(df), "forecast": forecast(df),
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


@app.get("/api/scan")
async def scan(market: str = "IN"):
    market = market.upper()
    if market not in UNIVERSE:
        raise HTTPException(400, "market must be IN or US")
    hit = _scan_cache.get(market)
    if hit and time.time() - hit[0] < 1200:
        return hit[1]

    def collect():
        with ThreadPoolExecutor(max_workers=8) as ex:
            return [r for r in ex.map(lambda kv: _row(*kv), UNIVERSE[market].items()) if r]

    rows = await asyncio.to_thread(collect)
    if not rows:
        raise HTTPException(502, "Could not load market data right now. Try again shortly.")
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
