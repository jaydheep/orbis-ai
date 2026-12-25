import asyncio
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import yfinance as yf
from fastapi import Response

from .live import router
from .universe import currency_for

_cache: dict = {}


def _one(sym: str):
    hit = _cache.get(sym)
    if hit and time.time() - hit[0] < 20:
        return hit[1]
    out = None
    try:
        fi = yf.Ticker(sym).fast_info

        def g(*keys):
            for k in keys:
                try:
                    v = fi[k]
                    if v is not None:
                        return float(v)
                except Exception:  # noqa: BLE001
                    pass
            return None

        last, prev = g("last_price", "lastPrice"), g("previous_close", "previousClose", "regularMarketPreviousClose")
        if last is None or prev is None:
            c = yf.Ticker(sym).history(period="5d", interval="1d")["Close"].dropna()
            last, prev = float(c.iloc[-1]), float(c.iloc[-2])
        nd = 4 if last < 10 else 2
        out = {"symbol": sym, "currency": currency_for(sym), "price": round(last, nd), "prev_close": round(prev, nd),
               "change": round(last - prev, nd), "change_pct": round(last / prev - 1, 4), "fetched": datetime.now(timezone.utc).isoformat()}
    except Exception:  # noqa: BLE001
        out = None
    if out:
        _cache[sym] = (time.time(), out)
    return out


@router.get("/api/quote")
async def quote(response: Response, symbols: str):
    """Lightweight live prices (a few seconds old): price, change since the previous close and change percent. For the app's live colours."""
    syms = [s.strip().upper() for s in symbols.split(",") if s.strip()][:25]

    def work():
        with ThreadPoolExecutor(max_workers=8) as ex:
            return [q for q in ex.map(_one, syms) if q]

    quotes = await asyncio.to_thread(work)
    response.headers["Cache-Control"] = "public, s-maxage=15, stale-while-revalidate=30"
    return {"quotes": quotes, "at": datetime.now(timezone.utc).isoformat()}
