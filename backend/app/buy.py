import asyncio
import json
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import numpy as np
from fastapi import HTTPException, Response
from numpy.lib.stride_tricks import sliding_window_view

from . import gemini
from . import pulse  # noqa: F401  (importing registers /api/pulse on the shared router)
from .live import CFG, _checkpoints, router

_cache: dict = {}

SYSTEM = (
    "You are a senior equity research analyst. You can use Google Search. Base every claim on facts you actually "
    "found (latest news, results, analyst views, sector, geopolitical and macro developments) or on the statistics provided. "
    "Never invent news, numbers or dates; if a date cannot be verified, say 'around' or give a month instead. "
    "Be specific, balanced and concise. This is for education, not financial advice."
)


def _slot(market: str):
    """Research schedule: open+30min, then hourly, then the close. Returns (latest checkpoint <= now, next checkpoint)."""
    tz = ZoneInfo(CFG[market]["tz"])
    now = datetime.now(tz)
    latest = nxt = None
    for k in range(-8, 9):
        day = (now + timedelta(days=k)).date()
        if day.weekday() >= 5:
            continue
        for t in _checkpoints(market, day, tz)[2]:
            if t <= now and (latest is None or t > latest):
                latest = t
            if t > now and (nxt is None or t < nxt):
                nxt = t
    return latest, nxt


def seconds_left(result: dict) -> int:
    try:
        return max(0, int((datetime.fromisoformat(result["valid_until"]) - datetime.now(timezone.utc)).total_seconds()))
    except (KeyError, ValueError, TypeError):
        return 0


def _spark(df):
    return [round(float(x), 2) for x in df["Close"].dropna().tail(60)]


def _hist(df):
    """What happened after every day in the stock's full history: the 6-month (126 trading days) forward return."""
    close = df["Close"].dropna()
    if len(close) < 400:
        return None
    r = (close.shift(-126) / close - 1).dropna()
    return {"win_rate": round(float((r > 0).mean()), 3), "p10": round(float(r.quantile(0.10)), 3),
            "p50": round(float(r.quantile(0.50)), 3), "p90": round(float(r.quantile(0.90)), 3),
            "since": int(close.index[0].year), "windows": int(len(r))}


def _ttt(df, horizon: int = 250):
    """Time to target from history: starting on any past day, how many trading days until the price first
    rose (or fell) by X% within the next year, and how often that happened at all."""
    close = df["Close"].dropna().to_numpy(dtype="float32")
    if len(close) < horizon + 300:
        return None
    win = sliding_window_view(close, horizon + 1)
    rel = win[:, 1:] / win[:, :1] - 1
    out = {"up": {}, "down": {}}
    for side, steps in (("up", (5, 10, 15, 25)), ("down", (5, 10, 15))):
        for x in steps:
            m = rel >= x / 100 if side == "up" else rel <= -x / 100
            hit = m.any(axis=1)
            if int(hit.sum()) < 20:
                out[side][str(x)] = None
                continue
            first = m.argmax(axis=1)[hit] + 1
            out[side][str(x)] = {"hit": round(float(hit.mean()), 3), "median": int(np.median(first)),
                                 "p25": int(np.percentile(first, 25)), "p75": int(np.percentile(first, 75))}
    return out


def _season(df):
    """Average return and share of up-years for each calendar month over the full history."""
    close = df["Close"].dropna()
    m = close.resample("ME").last().pct_change().dropna()
    if len(m) < 36:
        return None
    return {str(k): {"avg": round(float(v.mean()), 4), "win": round(float((v > 0).mean()), 3), "n": int(len(v))}
            for k, v in m.groupby(m.index.month)}


def _enrich(df):
    return {"hist": _hist(df), "ttt": _ttt(df), "season": _season(df)}


def _fallback(top, news_by, error):
    picks = []
    for r in top[:5]:
        pct = lambda v: "n/a" if v is None else f"{v * 100:+.0f}%"
        reasons = [{
            "category": "Technical", "title": "Trend and momentum",
            "detail": f"Technical score {r['score']}/100, 3-month return {pct(r['ret_3m'])}, 1-year return {pct(r['ret_1y'])}, RSI {r['rsi14']}.",
        }]
        heads = news_by.get(r["symbol"], [])
        if heads:
            reasons.append({"category": "News", "title": "Latest headline", "detail": heads[0]["title"]})
        h = r.get("hist")
        picks.append({**r, "thesis": "Strong price trend based on the full history (live news analysis unavailable).",
                      "conviction": min(85, 45 + r["score"] // 3), "expected_move_pct": round(r["score"] / 7, 1),
                      "bull_case_pct": round(h["p90"] * 100, 1) if h else None,
                      "bear_case_pct": round(h["p10"] * 100, 1) if h else None,
                      "scenario_note": "Range taken from this stock's own history (10th to 90th percentile of 6-month moves), not from news.",
                      "horizon": "3-6 months", "reasons": reasons, "news": heads[:3], "key_risks": ["Market-wide correction"],
                      "catalysts": ["Continued earnings growth"], "buy_advice": "Stagger purchases instead of buying all at once.",
                      "spark": r.get("spark", [])})
    return picks


async def run(market, get_rows, fetch_history, fetch_news, force=False):
    latest, nxt = _slot(market)
    slot = latest.isoformat() if latest else "none"
    now_utc = datetime.now(timezone.utc)
    hit = _cache.get(market)
    if hit and hit["slot"] == slot:
        age = (now_utc - datetime.fromisoformat(hit["result"]["generated_at"])).total_seconds()
        # A forced refresh (breaking news) is allowed at most once every 15 minutes to protect the free quota.
        if not (force and age > 900):
            return {**hit["result"], "cached": True, "force_denied": bool(force)}

    valid_ok = (nxt.astimezone(timezone.utc) if nxt else now_utc + timedelta(hours=1)).isoformat()
    valid_retry = (now_utc + timedelta(minutes=10)).isoformat()  # failed runs are retried after 10 minutes

    rows = await get_rows(market)
    ranked = sorted((dict(r) for r in rows), key=lambda r: r["score"], reverse=True)  # copies: never mutate the shared cache
    top, weak = ranked[:8], ranked[-3:]
    news_lists = await asyncio.gather(*[asyncio.to_thread(fetch_news, c["symbol"]) for c in top])
    news_by = {c["symbol"]: nl[:5] for c, nl in zip(top, news_lists)}
    by = {r["symbol"]: r for r in top + weak}

    frames = {}
    for r in top + weak:
        try:
            frames[r["symbol"]] = fetch_history(r["symbol"])
        except Exception:  # noqa: BLE001
            pass
    syms = [s for s in by if s in frames]
    extras = await asyncio.gather(*[asyncio.to_thread(_enrich, frames[s]) for s in syms])
    for s, e in zip(syms, extras):
        by[s].update(e)

    keys = ("symbol", "name", "price", "score", "ret_1m", "ret_3m", "ret_1y", "cagr", "rsi14", "pct_from_ath", "hist", "ttt", "season")
    cands = [{k: r.get(k) for k in keys} for r in top + weak]
    heads = "\n".join(
        f"{s}#{i}: {n['published'][:10]} | {n['source']} | {n['title']}"
        for s, nl in news_by.items() for i, n in enumerate(nl)
    ) or "None"
    today = datetime.now(timezone.utc).date()
    prompt = (
        f"Today is {today}. Screen {'Indian NSE' if market == 'IN' else 'US'} stocks to BUY for a 3-6 month horizon.\n"
        "Use Google Search to check, for each candidate: the latest news (last 2 weeks), quarterly results and their dates, "
        "brokerage or analyst views, sector trends, regulation, AND the geopolitical and macro backdrop (wars or conflicts, "
        "crude oil and fuel prices, gold, interest rates, the currency, elections, budgets, tariffs).\n"
        "Candidates with full-history stats (returns as decimals):\n"
        "- hist: win_rate (share of 6-month periods that ended higher), p10/p50/p90 6-month return.\n"
        "- ttt: from history, trading days until the price FIRST rose/fell by X% within a year. up/down -> X -> "
        "{hit: share of starts where it happened, median, p25, p75 trading days}.\n"
        "- season: calendar month (1-12) -> {avg monthly return, win share}.\n"
        f"{json.dumps(cands)}\n"
        "The last 3 candidates in the list are the weakest by trend, use them only for the 'avoid' list.\n"
        f"Headlines already collected (format SYMBOL#id: date | source | title):\n{heads}\n\n"
        "Think about the future in a balanced way: consider both the upside path and the downside path, and how events such as war, "
        "oil or gold spikes, rate changes or a weak currency would hit each stock. Tie every phase to a real catalyst you found.\n"
        "Pick the 5 best BUY candidates (only symbols from the list), ranked best first. Return ONLY a JSON object, no markdown, with keys: "
        "market_context (3 sentences on today's market, news and macro backdrop), "
        "macro_watch (array of 3-4 objects: trigger (e.g. 'Crude oil above $90', 'War escalation', 'Gold surge', 'Rate cut'), "
        "effect_on_market (one sentence), winners (array of candidate symbols), losers (array of candidate symbols)), "
        "picks (array of 5 objects: symbol, thesis (one sentence on why it can rise), conviction (0-100 integer), "
        "expected_move_pct (number, base-case % change in 3-6 months), bull_case_pct (number, realistic best case %), "
        "bear_case_pct (NEGATIVE number, realistic worst case %), scenario_note (one sentence on what separates bull from bear), "
        "days_to_target (object {min, likely, max}: calendar days from today until the expected price is reached, use ttt and news), "
        "target_dates (object {earliest, likely, latest}: dates as YYYY-MM-DD), "
        "timeline (array of 3-5 objects in date order: window (e.g. '20 Dec - 15 Jan'), direction ('up'|'down'|'sideways'), "
        "expected_move_pct (number for that window), reason (one sentence naming the catalyst, event or seasonal pattern)), "
        "key_dates (array of up to 4 objects: date (YYYY-MM-DD, or 'around <month>' if unverified), event, impact ('up'|'down'|'neutral')), "
        "macro_sensitivity (array of 3-4 objects: event (e.g. 'Crude oil rises', 'War escalates', 'Gold surges', 'Rupee weakens', 'Rate cut'), "
        "effect ('up'|'down'|'neutral'), how (one sentence)), "
        "horizon (string), reasons (array of 4-5 objects: category (News, Earnings, Sector, Technical, Macro or Valuation), "
        "title (short), detail (2 specific sentences with facts)), "
        "news_ids (array of integers: the numbers after '#' of the provided headlines that support this pick), "
        "key_risks (array of 2-3 strings), catalysts (array of 2-3 strings), buy_advice (one sentence on how to enter)), "
        "avoid (array of up to 3 objects: symbol, reason)."
    )

    base = {"market": market, "slot": slot, "cached": False, "generated_at": now_utc.isoformat()}
    try:
        data, sources, queries, model = await gemini.ask_grounded(prompt, SYSTEM)
    except gemini.GeminiError as e:
        for r in top:
            df = frames.get(r["symbol"])
            r["spark"] = _spark(df) if df is not None else []
        return {**base, "grounded": False, "error": str(e), "model": None, "sources": [], "queries": [],
                "market_context": "Live news analysis is unavailable right now, so these picks use price history only.",
                "macro_watch": [], "picks": _fallback(top, news_by, str(e)), "avoid": [], "valid_until": valid_retry}

    fields = ("thesis", "conviction", "expected_move_pct", "bull_case_pct", "bear_case_pct", "scenario_note", "days_to_target",
              "target_dates", "timeline", "key_dates", "macro_sensitivity", "horizon", "reasons", "key_risks", "catalysts", "buy_advice")
    picks = []
    for p in data.get("picks", []):
        r = by.get(p.get("symbol"))
        if not r:
            continue
        nl = news_by.get(r["symbol"], [])
        ev = [nl[i] for i in p.get("news_ids", []) if isinstance(i, int) and 0 <= i < len(nl)]
        df = frames.get(r["symbol"])
        picks.append({**r, **{k: p.get(k) for k in fields}, "news": ev, "spark": _spark(df) if df is not None else []})
    avoid = []
    for a in data.get("avoid", []):
        r = by.get(a.get("symbol"))
        if r:
            avoid.append({"symbol": r["symbol"], "name": r["name"], "currency": r["currency"], "price": r["price"], "reason": a.get("reason")})
    macro_watch = [w for w in data.get("macro_watch", []) if isinstance(w, dict)][:4]
    if not picks:
        return {**base, "grounded": False, "error": "Gemini returned no usable picks", "model": model,
                "sources": sources, "queries": queries, "market_context": data.get("market_context", ""),
                "macro_watch": macro_watch, "picks": _fallback(top, news_by, "no picks"), "avoid": avoid, "valid_until": valid_retry}

    result = {**base, "grounded": True, "error": None, "model": model, "sources": sources, "queries": queries,
              "market_context": data.get("market_context", ""), "macro_watch": macro_watch, "picks": picks[:5], "avoid": avoid,
              "valid_until": valid_ok, "next_label": nxt.strftime("%a %H:%M") if nxt else None}
    _cache[market] = {"slot": slot, "result": result}
    return result


@router.get("/api/research")
async def research(response: Response, market: str = "IN", force: int = 0):
    """Best stocks to buy. Runs once per checkpoint (open+30min, hourly, close) and is reused until the next one.
    force=1 re-runs early after breaking market-moving news (at most once per 15 minutes)."""
    from . import main as m  # lazy import: main is fully loaded by the time a request arrives
    market = market.upper()
    if market not in m.UNIVERSE:
        raise HTTPException(400, "market must be IN or US")
    result = await run(market, m.get_rows, m.fetch_history, m.fetch_news, bool(force))
    ttl = min(seconds_left(result), 900)
    if result.get("grounded") and ttl > 0 and not force:
        response.headers["Cache-Control"] = f"public, s-maxage={ttl}, stale-while-revalidate=120"
    else:
        response.headers["Cache-Control"] = "no-store"
    return result
