import asyncio
import json
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from . import gemini
from .live import CFG, _checkpoints

_cache: dict = {}

SYSTEM = (
    "You are a senior equity research analyst. You can use Google Search. Base every claim on facts you actually "
    "found (latest news, results, analyst views, sector and macro developments) or on the statistics provided. "
    "Never invent news, numbers or dates; if something cannot be verified, say so. Be specific and concise. "
    "This is for education, not financial advice."
)


def _slot(market: str):
    """Research schedule: open+30min, then hourly, then the close. Returns (latest checkpoint <= now, next checkpoint).

    Research is run once per slot and reused until the next checkpoint. Outside market hours and on weekends the
    slot stays on the last close, so nothing is re-researched.
    """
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


async def run(market, get_rows, fetch_history, fetch_news):
    latest, nxt = _slot(market)
    slot = latest.isoformat() if latest else "none"
    hit = _cache.get(market)
    if hit and hit["slot"] == slot:
        return {**hit["result"], "cached": True}

    now_utc = datetime.now(timezone.utc)
    valid_ok = (nxt.astimezone(timezone.utc) if nxt else now_utc + timedelta(hours=1)).isoformat()
    valid_retry = (now_utc + timedelta(minutes=10)).isoformat()  # failed runs are retried after 10 minutes

    rows = await get_rows(market)
    ranked = sorted(rows, key=lambda r: r["score"], reverse=True)
    top, weak = ranked[:8], ranked[-3:]
    news_lists = await asyncio.gather(*[asyncio.to_thread(fetch_news, c["symbol"]) for c in top])
    news_by = {c["symbol"]: nl[:5] for c, nl in zip(top, news_lists)}
    by = {r["symbol"]: r for r in top + weak}

    frames = {}
    for r in top + weak:
        try:
            frames[r["symbol"]] = fetch_history(r["symbol"])
            r["hist"] = _hist(frames[r["symbol"]])
        except Exception:  # noqa: BLE001
            r["hist"] = None

    keys = ("symbol", "name", "price", "score", "ret_1m", "ret_3m", "ret_1y", "cagr", "rsi14", "pct_from_ath", "hist")
    cands = [{k: r.get(k) for k in keys} for r in top + weak]
    heads = "\n".join(
        f"{s}#{i}: {n['published'][:10]} | {n['source']} | {n['title']}"
        for s, nl in news_by.items() for i, n in enumerate(nl)
    ) or "None"
    prompt = (
        f"Today is {datetime.now(timezone.utc).date()}. Screen {'Indian NSE' if market == 'IN' else 'US'} stocks to BUY "
        "for a 3-6 month horizon.\n"
        "Use Google Search to check, for each candidate, the latest news (last 2 weeks), quarterly results, brokerage or "
        "analyst views, sector trends, regulation and macro factors.\n"
        f"Candidates with full-history stats (returns as decimals). 'hist' = what happened after every day in the stock's "
        f"history: win_rate (share of 6-month periods that ended higher), p10/p50/p90 (10th/median/90th percentile 6-month return):\n{json.dumps(cands)}\n"
        "The last 3 candidates in the list are the weakest by trend, use them only for the 'avoid' list.\n"
        f"Headlines already collected (format SYMBOL#id: date | source | title):\n{heads}\n\n"
        "Pick the 5 best BUY candidates (only symbols from the list), ranked best first. Return ONLY a JSON object, no markdown, with keys: "
        "market_context (3 sentences on today's market and macro backdrop), "
        "picks (array of 5 objects: symbol, thesis (one sentence on why it can rise), conviction (0-100 integer), "
        "expected_move_pct (number, the base-case % change in 3-6 months), "
        "bull_case_pct (number, realistic best case % if the catalysts play out), "
        "bear_case_pct (NEGATIVE number, realistic worst case % if the risks play out), "
        "scenario_note (one sentence on what separates the bull case from the bear case). "
        "Base bull/bear on the news and results you found AND the stock's own history (hist, volatility); do not make them symmetric by default. "
        "horizon (string), "
        "reasons (array of 4-5 objects: category (one of News, Earnings, Sector, Technical, Macro, Valuation), "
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
                "picks": _fallback(top, news_by, str(e)), "avoid": [], "valid_until": valid_retry}

    picks = []
    for p in data.get("picks", []):
        r = by.get(p.get("symbol"))
        if not r:
            continue
        nl = news_by.get(r["symbol"], [])
        ev = [nl[i] for i in p.get("news_ids", []) if isinstance(i, int) and 0 <= i < len(nl)]
        df = frames.get(r["symbol"])
        picks.append({**r, **{k: p.get(k) for k in ("thesis", "conviction", "expected_move_pct", "bull_case_pct", "bear_case_pct",
                                                     "scenario_note", "horizon", "reasons", "key_risks", "catalysts", "buy_advice")},
                      "news": ev, "spark": _spark(df) if df is not None else []})
    avoid = []
    for a in data.get("avoid", []):
        r = by.get(a.get("symbol"))
        if r:
            avoid.append({"symbol": r["symbol"], "name": r["name"], "currency": r["currency"], "price": r["price"], "reason": a.get("reason")})
    if not picks:
        return {**base, "grounded": False, "error": "Gemini returned no usable picks", "model": model,
                "sources": sources, "queries": queries, "market_context": data.get("market_context", ""),
                "picks": _fallback(top, news_by, "no picks"), "avoid": avoid, "valid_until": valid_retry}

    result = {**base, "grounded": True, "error": None, "model": model, "sources": sources, "queries": queries,
              "market_context": data.get("market_context", ""), "picks": picks[:5], "avoid": avoid,
              "valid_until": valid_ok, "next_label": nxt.strftime("%a %H:%M") if nxt else None}
    _cache[market] = {"slot": slot, "result": result}
    return result
