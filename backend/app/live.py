import asyncio
import json
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import yfinance as yf
from fastapi import APIRouter, HTTPException

from . import gemini
from .universe import UNIVERSE, currency_for

router = APIRouter()

CFG = {
    "IN": {"tz": "Asia/Kolkata", "open": (9, 15), "close": (15, 30), "index": "^NSEI", "name": "Nifty 50"},
    "US": {"tz": "America/New_York", "open": (9, 30), "close": (16, 0), "index": "^GSPC", "name": "S&P 500"},
}
_bars_cache: dict = {}
_note_cache: dict = {}

SYSTEM = (
    "You are an intraday market analyst writing a short checkpoint update for retail investors. Use ONLY the data "
    "provided. Never invent news or numbers. Be concise and plain. Respond with valid JSON only. Not financial advice."
)


def _load_bars(symbol: str, tz):
    try:
        df = yf.Ticker(symbol).history(period="5d", interval="5m", auto_adjust=False)
    except Exception:  # noqa: BLE001
        return None
    if df is None or df.empty:
        return None
    df.index = df.index.tz_convert(tz)
    return df


async def _all_bars(market: str, tz):
    hit = _bars_cache.get(market)
    if hit and time.time() - hit[0] < 240:
        return hit[1]
    syms = [CFG[market]["index"], *UNIVERSE[market].keys()]

    def work():
        with ThreadPoolExecutor(max_workers=8) as ex:
            return dict(zip(syms, ex.map(lambda s: _load_bars(s, tz), syms)))

    data = await asyncio.to_thread(work)
    _bars_cache[market] = (time.time(), data)
    return data


def _checkpoints(market: str, day, tz):
    """Open + 30 min, then every hour, and a final update at the close."""
    (oh, om), (ch, cm) = CFG[market]["open"], CFG[market]["close"]
    o = datetime(day.year, day.month, day.day, oh, om, tzinfo=tz)
    c = datetime(day.year, day.month, day.day, ch, cm, tzinfo=tz)
    cps, t = [], o + timedelta(minutes=30)
    while t < c:
        cps.append(t)
        t += timedelta(hours=1)
    cps.append(c)
    return o, c, cps


def _next_update(market: str, now, tz):
    for k in range(9):
        day = (now + timedelta(days=k)).date()
        if day.weekday() >= 5:
            continue
        for t in _checkpoints(market, day, tz)[2]:
            if t > now:
                return t
    return None


def _snap(df, sdate, T):
    day = df[df.index.date == sdate]
    if day.empty:
        return None
    prev = df[df.index.date < sdate]
    pc = float(prev["Close"].iloc[-1]) if not prev.empty else float(day["Open"].iloc[0])
    upto = day[day.index < T]
    if upto.empty:
        return None
    price, o = float(upto["Close"].iloc[-1]), float(day["Open"].iloc[0])
    return {"price": round(price, 2), "open": round(o, 2), "prev_close": round(pc, 2),
            "high": round(float(upto["High"].max()), 2), "low": round(float(upto["Low"].min()), 2),
            "volume": int(upto["Volume"].sum()), "chg_open": round(price / o - 1, 4), "chg_prev": round(price / pc - 1, 4)}


def _summary(rows, idx):
    if not rows:
        return None
    by_open = sorted(rows, key=lambda r: r["chg_open"], reverse=True)
    avg = sum(r["chg_open"] for r in rows) / len(rows)
    adv = sum(1 for r in rows if r["chg_prev"] > 0)
    dec = len(rows) - adv
    mood = "Bullish" if avg > 0.004 and adv > dec * 1.4 else "Bearish" if avg < -0.004 and dec > adv * 1.4 else "Mixed"
    pick = lambda r: {k: r[k] for k in ("symbol", "name", "currency", "price", "chg_open", "chg_prev")}
    return {"advancers": adv, "decliners": dec, "avg_chg_open": round(avg, 4), "mood": mood,
            "gainers": [pick(r) for r in by_open[:3]], "losers": [pick(r) for r in by_open[-3:][::-1]], "index": idx}


def _rule_note(sm):
    if not sm:
        return None
    top, low = sm["gainers"][0], sm["losers"][0]
    return {
        "source": "rules", "mood": sm["mood"],
        "headline": f"{sm['mood']} tone: {sm['advancers']} stocks up, {sm['decliners']} down",
        "what_happened": (f"The average tracked stock is {sm['avg_chg_open'] * 100:+.2f}% since the open. "
                          f"{top['name']} leads ({top['chg_open'] * 100:+.1f}%) while {low['name']} lags ({low['chg_open'] * 100:+.1f}%)."),
        "watch_next": "Watch whether the leaders hold their gains and whether the laggards stabilise before the next update.",
        "buy_now": [{"symbol": g["symbol"], "reason": f"Leading the session at {g['chg_open'] * 100:+.1f}% since the open"} for g in sm["gainers"] if g["chg_open"] > 0],
        "avoid_now": [{"symbol": g["symbol"], "reason": f"Weakest today at {g['chg_open'] * 100:+.1f}% since the open"} for g in sm["losers"] if g["chg_open"] < 0],
    }


async def _ai_note(market, sdate, label, minutes, rows, sm):
    key = (market, str(sdate), label)
    hit = _note_cache.get(key)
    if hit and (hit["note"] or time.time() - hit["ts"] < 300):
        return hit["note"]
    compact = [[r["symbol"], r["chg_open"], r["chg_prev"], r["chg_last"]] for r in rows]
    prompt = (
        f"Market: {'India NSE' if market == 'IN' else 'US'}. Checkpoint {label} local time, {minutes} minutes after the open.\n"
        f"Index: {json.dumps(sm['index'])}. Breadth: {sm['advancers']} up, {sm['decliners']} down. Average since open: {sm['avg_chg_open']}.\n"
        f"Rows [symbol, change since open, change vs previous close, change since previous update] (decimals):\n{json.dumps(compact)}\n\n"
        "Return JSON with keys: mood (Bullish|Bearish|Mixed), headline (max 12 words), what_happened (2 sentences), "
        "watch_next (2 sentences on what to watch before the next update), "
        "buy_now (up to 3 objects {symbol, reason}: strongest stocks with momentum right now), "
        "avoid_now (up to 3 objects {symbol, reason}: weakest right now). Use only symbols from the rows."
    )
    try:
        note = await gemini.ask_json(prompt, SYSTEM)
        note["source"] = "gemini"
    except Exception:  # noqa: BLE001
        note = None
    _note_cache[key] = {"note": note, "ts": time.time()}
    return note


@router.get("/api/live")
async def live(market: str = "IN"):
    """Intraday checkpoints: 30 min after the open, then hourly, then the close."""
    market = market.upper()
    if market not in CFG:
        raise HTTPException(400, "market must be IN or US")
    tz = ZoneInfo(CFG[market]["tz"])
    now = datetime.now(tz)
    data = await _all_bars(market, tz)
    dates = [df.index[-1].date() for df in data.values() if df is not None]
    if not dates:
        raise HTTPException(502, "Intraday data is unavailable right now. Try again shortly.")
    sdate = max(dates)
    today = now.date()
    is_today = sdate == today
    o, c, cps = _checkpoints(market, sdate, tz)

    if is_today:
        status = "LIVE" if now < c else "CLOSED"
    else:
        ot, _, _ = _checkpoints(market, today, tz)
        status = "PRE_OPEN" if today.weekday() < 5 and now < ot else "CLOSED"

    idx_sym = CFG[market]["index"]
    out, last_price, latest = [], {}, None
    for k, T in enumerate(cps):
        done = (now >= T) if is_today else True
        item = {"label": T.strftime("%H:%M"), "time": T.isoformat(), "minutes": int((T - o).total_seconds() // 60),
                "status": "done" if done else "upcoming", "snapshot": None}
        if done:
            rows = []
            for sym, name in UNIVERSE[market].items():
                df = data.get(sym)
                s = _snap(df, sdate, T) if df is not None else None
                if not s:
                    continue
                s.update(symbol=sym, name=name, currency=currency_for(sym))
                s["chg_last"] = round(s["price"] / last_price.get(sym, s["open"]) - 1, 4)
                last_price[sym] = s["price"]
                rows.append(s)
            idf = data.get(idx_sym)
            isnap = _snap(idf, sdate, T) if idf is not None else None
            idx = {"name": CFG[market]["name"], "price": isnap["price"], "chg_open": isnap["chg_open"],
                   "chg_prev": isnap["chg_prev"]} if isnap else None
            sm = _summary(rows, idx)
            if sm:
                item["snapshot"] = {"rows": rows, "summary": sm, "note": _rule_note(sm), "_rows": rows}
                latest = k
        out.append(item)

    # Gemini commentary only for the latest checkpoint (cached per checkpoint); earlier ones reuse a cached note if any.
    for k, item in enumerate(out):
        snap = item["snapshot"]
        if not snap:
            continue
        rows = snap.pop("_rows")
        key = (market, str(sdate), item["label"])
        if k == latest:
            note = await _ai_note(market, sdate, item["label"], item["minutes"], rows, snap["summary"])
        else:
            note = (_note_cache.get(key) or {}).get("note")
        if note:
            snap["note"] = note

    nxt = _next_update(market, now, tz) if (not is_today or now < c) else _next_update(market, now, tz)
    return {"market": market, "status": status, "session_date": str(sdate), "is_today": is_today,
            "now": now.isoformat(), "tz": CFG[market]["tz"],
            "hours": {"open": o.strftime("%H:%M"), "close": c.strftime("%H:%M")},
            "checkpoints": out, "latest": latest,
            "next_update_at": nxt.isoformat() if nxt else None, "next_update_label": nxt.strftime("%a %H:%M") if nxt else None}
