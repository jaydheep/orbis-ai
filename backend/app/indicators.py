from __future__ import annotations

import math

import numpy as np
import pandas as pd


def _f(x, nd=4):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(x) or math.isinf(x) else round(x, nd)


def _rsi(close: pd.Series, n: int = 14) -> pd.Series:
    d = close.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + up / dn.replace(0, np.nan))


def _ret(close: pd.Series, days: int):
    if len(close) <= days:
        return None
    return _f(close.iloc[-1] / close.iloc[-1 - days] - 1)


def summarize(df: pd.DataFrame) -> dict:
    close = df["Close"].dropna()
    last = float(close.iloc[-1])
    years = max((close.index[-1] - close.index[0]).days / 365.25, 0.01)
    cagr = (last / float(close.iloc[0])) ** (1 / years) - 1
    daily = close.pct_change().dropna()
    vol = float(daily.tail(756).std() * np.sqrt(252))
    mdd = float((close / close.cummax() - 1).min())
    sma50 = close.rolling(50).mean().iloc[-1]
    sma200 = close.rolling(200).mean().iloc[-1]
    macd = close.ewm(span=12, adjust=False).mean() - close.ewm(span=26, adjust=False).mean()
    macd_hist = float((macd - macd.ewm(span=9, adjust=False).mean()).iloc[-1])
    hi52, lo52 = close.tail(252).max(), close.tail(252).min()
    yearly = close.resample("YE").last().pct_change().dropna().tail(12)
    return {
        "price": _f(last, 2),
        "first_date": str(close.index[0].date()),
        "last_date": str(close.index[-1].date()),
        "years_of_history": _f(years, 1),
        "cagr": _f(cagr),
        "ret_1m": _ret(close, 21), "ret_3m": _ret(close, 63), "ret_6m": _ret(close, 126),
        "ret_1y": _ret(close, 252), "ret_3y": _ret(close, 756), "ret_5y": _ret(close, 1260),
        "volatility": _f(vol), "max_drawdown": _f(mdd),
        "sma50": _f(sma50, 2), "sma200": _f(sma200, 2),
        "rsi14": _f(_rsi(close).iloc[-1], 1), "macd_hist": _f(macd_hist, 3),
        "pct_from_52w_high": _f(last / hi52 - 1), "pct_from_52w_low": _f(last / lo52 - 1),
        "all_time_high": _f(close.max(), 2), "pct_from_ath": _f(last / close.max() - 1),
        "yearly_returns": {str(i.year): _f(v) for i, v in yearly.items()},
    }


def score(s: dict) -> int:
    """Rule-based technical score from -100 (very bearish) to +100 (very bullish)."""
    clip = lambda v, lo, hi: max(lo, min(hi, v))
    sc = 0.0
    if s.get("sma50") and s.get("sma200"):
        sc += 20 if s["price"] > s["sma50"] else -20
        sc += 15 if s["sma50"] > s["sma200"] else -15
    if s.get("ret_3m") is not None:
        sc += clip(s["ret_3m"] * 100, -20, 20)
    if s.get("ret_6m") is not None:
        sc += clip(s["ret_6m"] * 100, -30, 30) * 0.5
    if s.get("ret_1y") is not None:
        sc += clip(s["ret_1y"] * 100, -40, 40) * 0.25
    rsi = s.get("rsi14")
    if rsi is not None:
        sc += -10 if rsi > 75 else (5 if rsi < 30 else 0)
    if s.get("macd_hist") is not None:
        sc += 8 if s["macd_hist"] > 0 else -8
    return int(clip(round(sc), -100, 100))


def history_points(df: pd.DataFrame) -> list[dict]:
    close = df["Close"].dropna()
    if len(close) > 3000:
        close = close.resample("W").last().dropna()
    return [{"d": str(i.date()), "c": round(float(v), 2)} for i, v in close.items()]


def forecast(df: pd.DataFrame, days: int = 90) -> list[dict]:
    """Simple log-linear trend projection with a +/-1.5 sigma band (illustrative only)."""
    close = df["Close"].dropna().tail(504)
    if len(close) < 60:
        return []
    y = np.log(close.values)
    x = np.arange(len(y))
    slope, intercept = np.polyfit(x, y, 1)
    sigma = float(np.std(y - (slope * x + intercept)))
    dates = pd.bdate_range(close.index[-1] + pd.Timedelta(days=1), periods=days)
    out = []
    for k, d in enumerate(dates, start=1):
        mid = slope * (len(y) - 1 + k) + intercept
        spread = 1.5 * sigma * math.sqrt(1 + k / 60)
        out.append({"d": str(d.date()), "f": round(math.exp(mid), 2),
                    "lo": round(math.exp(mid - spread), 2), "hi": round(math.exp(mid + spread), 2)})
    return out
