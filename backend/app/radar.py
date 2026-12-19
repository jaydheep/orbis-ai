import asyncio
import hashlib
import json
import math
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import numpy as np
import pandas as pd
import yfinance as yf
from fastapi import HTTPException, Response
from numpy.lib.stride_tricks import sliding_window_view

from . import gemini
from .indicators import _rsi
from .live import router
from .pulse import _collect as pulse_collect
from .universe import UNIVERSE

_cache: dict = {}
_ai_cache: dict = {}

SYSTEM = (
    "You are a cross-asset investment strategist. You receive a quantitative table (momentum, volatility, simulated odds, "
    "historical speed) for many assets plus macro headlines. Think like a risk manager: fast gains always come with fast losses. "
    "Use ONLY the data provided and only symbols from the table. Never promise returns. Respond with valid JSON only. "
    "Education only, not financial advice."
)


def _assets():
    a = [(s, n, "India stocks", "₹") for s, n in UNIVERSE["IN"].items()]
    a += [(s, n, "US stocks", "$") for s, n in UNIVERSE["US"].items()]
    a += [("^NSEI", "Nifty 50", "Indices", ""), ("^GSPC", "S&P 500", "Indices", ""), ("^IXIC", "Nasdaq", "Indices", ""), ("^BSESN", "Sensex", "Indices", "")]
    a += [("GC=F", "Gold", "Commodities", "$"), ("SI=F", "Silver", "Commodities", "$"), ("CL=F", "Crude oil", "Commodities", "$"), ("HG=F", "Copper", "Commodities", "$")]
    a += [("BTC-USD", "Bitcoin", "Crypto", "$"), ("ETH-USD", "Ethereum", "Crypto", "$"), ("SOL-USD", "Solana", "Crypto", "$"), ("XRP-USD", "XRP", "Crypto", "$"), ("DOGE-USD", "Dogecoin", "Crypto", "$")]
    a += [("^NSEBANK", "Nifty Bank", "Sectors", ""), ("^CNXIT", "Nifty IT", "Sectors", ""), ("^CNXPHARMA", "Nifty Pharma", "Sectors", ""),
          ("^CNXAUTO", "Nifty Auto", "Sectors", ""), ("^CNXMETAL", "Nifty Metal", "Sectors", ""), ("^CNXENERGY", "Nifty Energy", "Sectors", ""),
          ("XLK", "US Tech", "Sectors", "$"), ("XLE", "US Energy", "Sectors", "$"), ("XLF", "US Financials", "Sectors", "$")]
    return a


def _r(x, nd=4):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(x) or math.isinf(x) else round(x, nd)


def _series(sym):
    try:
        df = yf.Ticker(sym).history(period="3y", auto_adjust=True)
    except Exception:  # noqa: BLE001
        return None
    if df is None or df.empty:
        return None
    c = df["Close"].dropna()
    if len(c) < 260:
        return None
    idx = pd.DatetimeIndex(c.index)
    if idx.tz is not None:
        idx = idx.tz_localize(None)
    c = pd.Series(c.values, index=idx.normalize())
    return c[~c.index.duplicated(keep="last")]


def _speed_table(c: pd.Series, horizon=126):
    """Starting on any past day, trading days until the price FIRST rose/fell by X% inside the next 6 months."""
    a = c.to_numpy(dtype="float32")
    if len(a) < horizon + 150:
        return {}
    win = sliding_window_view(a, horizon + 1)
    rel = win[:, 1:] / win[:, :1] - 1
    out = {}
    for name, x in (("up5", 0.05), ("up10", 0.10), ("up20", 0.20), ("dn10", -0.10)):
        m = rel >= x if x > 0 else rel <= x
        hit = m.any(axis=1)
        out[name] = None if hit.sum() < 15 else {"hit": _r(hit.mean(), 3), "median": int(np.median(m.argmax(axis=1)[hit] + 1))}
    return out


def _metrics(sym, name, cls, unit, c: pd.Series):
    ann = 365 if cls == "Crypto" else 252
    r = np.log(c).diff().dropna()

    def ago(days):
        s = c[: c.index[-1] - pd.Timedelta(days=days)]
        return None if s.empty else float(c.iloc[-1] / s.iloc[-1] - 1)

    t = c.tail(ann)
    rr = r.tail(504).to_numpy()
    rr = rr - 0.5 * rr.mean()  # remove half of the past drift so the simulation is not over-optimistic
    fin = np.exp(np.random.default_rng(42).choice(rr, size=(3000, 63)).sum(axis=1)) - 1
    sp = _speed_table(c)
    sma50 = float(c.tail(50).mean())
    sma200 = float(c.tail(200).mean()) if len(c) >= 200 else None
    price = float(c.iloc[-1])
    return {
        "symbol": sym, "name": name, "cls": cls, "unit": unit, "price": _r(price, 4 if price < 10 else 2),
        "chg_1w": _r(ago(7)), "chg_1m": _r(ago(30)), "chg_3m": _r(ago(91)), "chg_6m": _r(ago(182)), "chg_1y": _r(ago(364)),
        "vol": _r(r.tail(ann).std() * math.sqrt(ann)), "mdd": _r((t / t.cummax() - 1).min()),
        "rsi": _r(_rsi(c).iloc[-1], 1), "from_high": _r(price / float(t.max()) - 1),
        "trend_up": bool(price > sma50 and (sma200 is None or sma50 > sma200)),
        "p_up10": _r((fin >= 0.10).mean(), 3), "p_dn10": _r((fin <= -0.10).mean(), 3),
        "sim": {"p5": _r(np.percentile(fin, 5)), "p50": _r(np.percentile(fin, 50)), "p95": _r(np.percentile(fin, 95))},
        "days_up10": (sp.get("up10") or {}).get("median"), "hit_up10": (sp.get("up10") or {}).get("hit"),
        "days_up5": (sp.get("up5") or {}).get("median"), "days_up20": (sp.get("up20") or {}).get("median"),
        "days_dn10": (sp.get("dn10") or {}).get("median"), "hit_dn10": (sp.get("dn10") or {}).get("hit"),
        "spark": [_r(x, 4) for x in c.tail(40)],
    }


def _build():
    assets = _assets()
    with ThreadPoolExecutor(max_workers=8) as ex:
        series = list(ex.map(lambda a: _series(a[0]), assets))
    items = [_metrics(*a, c) for a, c in zip(assets, series) if c is not None]
    if len(items) < 8:
        return None
    df = pd.DataFrame(items)
    rk = lambda s: s.rank(pct=True) * 100
    vel = 0.6 * df["chg_1m"].fillna(0) + 0.4 * df["chg_3m"].fillna(0) / 3
    df["speed"] = 0.5 * rk(df["p_up10"]) + 0.5 * rk(vel)
    df["risk"] = 0.5 * rk(df["vol"]) + 0.3 * rk(df["p_dn10"]) + 0.2 * rk(-df["mdd"])
    df["edge"] = df["p_up10"] - df["p_dn10"]
    edge_rank = rk(df["edge"])
    df["score"] = (0.45 * df["speed"] + 0.35 * edge_rank + 0.20 * (100 - df["risk"])) * np.where(df["trend_up"], 1.0, 0.7)
    for i, row in df.iterrows():
        items[i]["speed"], items[i]["risk"] = _r(row["speed"], 1), _r(row["risk"], 1)
        items[i]["edge"], items[i]["score"] = _r(row["edge"], 3), _r(row["score"], 1)
        up, mo = row["trend_up"], (row["chg_1m"] if row["chg_1m"] == row["chg_1m"] else 0)
        label = "neutral"
        if row["speed"] >= 70 and up and (row["rsi"] or 0) <= 80:
            label = "fast"
        elif edge_rank[i] >= 75 and up and row["risk"] <= 70:
            label = "smart"
        elif row["risk"] <= 35 and up and (row["chg_1y"] or 0) > 0:
            label = "steady"
        elif (not up) and mo < 0 and row["risk"] >= 55:
            label = "avoid"
        items[i]["label"] = label

    def top(label, key, n=8, rev=True):
        sel = sorted((x for x in items if x["label"] == label), key=lambda x: x[key], reverse=rev)[:n]
        return [x["symbol"] for x in sel]

    buckets = {"fast": top("fast", "speed"), "smart": top("smart", "score"), "steady": top("steady", "score"), "avoid": top("avoid", "risk")}
    g = df.groupby("cls")
    classes = [{"cls": k, "n": int(len(v)), "chg_1m": _r(v["chg_1m"].mean()), "chg_3m": _r(v["chg_3m"].mean()), "risk": _r(v["risk"].mean(), 1),
                "up": int(v["trend_up"].sum())} for k, v in g]
    return {"items": items, "buckets": buckets, "classes": classes, "loaded": len(items), "total": len(assets)}


async def _ai(data, macro):
    by = {x["symbol"]: x for x in data["items"]}
    pick = sorted(data["items"], key=lambda x: x["score"], reverse=True)[:14] + [by[s] for s in data["buckets"]["avoid"][:4]]
    rows = [[x["symbol"], x["name"], x["cls"], x["chg_1m"], x["chg_3m"], x["vol"], x["p_up10"], x["p_dn10"], x["days_up10"], x["rsi"], x["trend_up"], x["label"]] for x in pick]
    key = hashlib.md5(json.dumps([[r[0], r[6]] for r in rows] + [macro.get("titles", [])[:6]]).encode()).hexdigest()
    hit = _ai_cache.get(key)
    if hit and (hit["a"] or time.time() - hit["t"] < 300):
        return hit["a"]
    prompt = (
        "Rows [symbol, name, asset class, 1-month change, 3-month change, annual volatility, simulated chance of +10% within 3 months, "
        "simulated chance of -10% within 3 months, historical median trading days to reach +10%, RSI, uptrend, label]:\n"
        f"{json.dumps(rows)}\n"
        f"Asset-class momentum: {json.dumps([[c['cls'], c['chg_1m'], c['chg_3m']] for c in data['classes']])}\n"
        f"Macro moves today [name, 1-day change]: {json.dumps(macro.get('tiles', []))}\n"
        f"Latest market headlines: {json.dumps(macro.get('titles', [])[:8])}\n\n"
        "Think step by step like a risk manager. Which assets can plausibly gain fastest, and what is the price of that speed? "
        "Return JSON with keys: headline (max 14 words), regime (Risk-on|Risk-off|Mixed), regime_reason (2 sentences using the data), "
        "top_ideas (array of 5 objects: symbol, why (2 sentences using the numbers), speed ('days to weeks'|'weeks to months'|'months'), "
        "risk ('Low'|'Medium'|'High'|'Very high'), entry (one sentence on how to enter, e.g. in parts or on a dip), "
        "exit (one sentence with a stop rule and a profit rule), size_pct (integer: maximum percent of a portfolio for this idea)), "
        "portfolio_mix (array of objects bucket ('Steady core'|'Growth'|'Fast and aggressive'|'Cash or safe'), pct (integer), why; pct sum must be 100), "
        "avoid (array of up to 4 objects: symbol, why), "
        "rules (array of 4 short discipline rules), scenarios (array of 3 objects: if (e.g. 'Oil spikes' or 'Rates are cut' or 'War escalates'), then (one sentence on which of these assets win or lose)), "
        "honest_note (one sentence: nobody can guarantee fast money and the faster the target, the bigger the possible loss)."
    )
    try:
        a = await gemini.ask_json(prompt, SYSTEM)
    except Exception:  # noqa: BLE001
        a = None
    _ai_cache[key] = {"a": a, "t": time.time()}
    return a


@router.get("/api/radar")
async def radar(response: Response):
    """Cross-asset opportunity radar: speed vs risk for stocks, indices, gold, crypto and sectors, with an AI strategist."""
    hit = _cache.get("r")
    if hit and time.time() - hit[0] < 600:
        data = hit[1]
    else:
        data = await asyncio.to_thread(_build)
        if not data:
            raise HTTPException(502, "Market data is unavailable right now. Try again shortly.")
        _cache["r"] = (time.time(), data)
    macro, heads = {"tiles": [], "titles": []}, 0
    try:
        p = await pulse_collect("IN")
        macro = {"tiles": [[t["label"], t["chg"]] for t in p["tiles"]], "titles": [h["title"] for h in p["headlines"]]}
        heads = len(p["headlines"])
    except Exception:  # noqa: BLE001
        pass
    ai = await _ai(data, macro)
    response.headers["Cache-Control"] = "public, s-maxage=600, stale-while-revalidate=120"
    return {**data, "ai": ai, "headlines_used": heads, "updated": datetime.now(timezone.utc).isoformat()}
