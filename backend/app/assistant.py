import asyncio
import json
import os
import re
from datetime import datetime, timezone

import httpx
from fastapi import HTTPException, Response
from pydantic import BaseModel

from . import buy as buy_mod
from . import hub as hub_mod
from . import live as live_mod
from . import metals as metals_mod
from . import pulse as pulse_mod
from . import radar as radar_mod
from .gemini import URL, GeminiError, _key
from .indicators import score, summarize
from .live import router
from .translate import CODES
from .universe import UNIVERSE, currency_for, name_for

TABS = {"buy", "radar", "live", "metals", "ai", "crypto", "economy", "world", "sectors", "guide", "picks", "scan", "settings"}

SCREENS = {
    "buy": "Buy Stocks screen: the AI's top five stocks to buy with a price outlook (how high each can rise and how low it can fall), days and dates to reach the target, which months it usually rises, the news and world events behind each pick, buy zone, target and stop-loss. Research refreshes 30 minutes after the market opens and then every hour.",
    "radar": "Invest Now screen: ranks about 55 assets (stocks, indices, gold, crypto, sectors) by speed and risk, shows simulated odds of gaining or losing 10 percent in three months, and has an AI strategist with top ideas and a suggested portfolio mix. Fast gains always carry fast-loss risk.",
    "live": "Live Updates screen: a market update 30 minutes after the open, then every hour until the close, with the market mood, index move, strong and weak stocks and a table of every tracked stock.",
    "metals": "Gold and Silver screen: live gold, silver, platinum, palladium and copper rates in rupees or dollars, a rate card for 24, 22 and 18 carat gold, price history, when prices rose and fell, all-time highs, month patterns and AI commentary. Diamonds have no public live price, so only demand indicators are shown.",
    "ai": "Tech and AI screen: the latest AI and technology news, an AI briefing, AI stocks and how they compare with the Nasdaq over the last twelve months.",
    "crypto": "Crypto screen: Bitcoin, Ethereum, Solana and other coins with live prices, news, an AI briefing and a twelve month comparison.",
    "economy": "Economy screen: rupee and dollar, bond yields, volatility indexes, crude oil and gold with the latest news on RBI, the US Fed and inflation, plus an AI briefing.",
    "world": "World Markets screen: a heatmap of twelve major indices across the US, Europe, Asia and India with news and an AI briefing.",
    "sectors": "Sectors screen: Indian and US sectors ranked by performance with a heatmap, so you can see which sectors lead and which lag.",
    "guide": "Order Guide screen: explains Delivery, Intraday and MTF orders with pros, risks and when to use each, a quick chooser, an order planner that works out quantity, limit price, stop-loss and target, and a table showing what leverage does to your money. Delivery suits holding for months, intraday is same-day and risky, MTF is borrowed money with daily interest.",
    "picks": "Quick Picks screen: a fast list of the AI's buy picks with buy zone, target, stop-loss, a budget splitter that shows how much to put in each, and an avoid list.",
    "scan": "Scanner screen: stocks likely to go up, likely to go down and trending now, with a ranked table of all tracked stocks.",
    "settings": "Settings screen: choose any of more than 130 languages or Tanglish, register your voice so the assistant answers only you, set voice speed and voice, choose the default market and clear saved data.",
}


def _decl(name, desc, props=None, required=None):
    d = {"name": name, "description": desc}
    if props:
        d["parameters"] = {"type": "OBJECT", "properties": props, "required": required or list(props)}
    return d


MKT = {"type": "STRING", "enum": ["IN", "US"], "description": "IN for Indian NSE, US for US market"}
DECLS = [
    _decl("get_stock", "Live analysis of one stock, index, crypto or commodity: price, returns over time, RSI, trend, volatility, the last few sessions and headlines. Use a Yahoo Finance symbol such as TCS.NS, RELIANCE.NS, AAPL, NVDA, ^NSEI, BTC-USD, GC=F.",
          {"symbol": {"type": "STRING", "description": "Yahoo Finance symbol"}}),
    _decl("get_buy_picks", "The AI's best stocks to buy right now with thesis, expected price, best and worst case, days to target, key risks and reasons (the Buy Stocks screen).", {"market": MKT}),
    _decl("get_metals", "Latest gold, silver, platinum, palladium and copper prices with changes, USD/INR and India per-gram and per-10-gram parity rates (the Gold and Silver screen)."),
    _decl("get_macro", "Macro radar: crude oil, Brent, gold, USD/INR, US 10Y yield, VIX, main index and the latest market-moving headlines.", {"market": MKT}),
    _decl("get_topic", "Live prices, latest headlines and an AI briefing for a topic screen.",
          {"topic": {"type": "STRING", "enum": ["ai", "crypto", "economy", "world", "sectors"], "description": "ai = Tech and AI, crypto, economy, world = world markets, sectors"}}),
    _decl("get_radar", "Cross-asset radar (Invest Now screen): which assets can gain fastest, their risk, simulated odds, the AI strategist's regime, top ideas and portfolio mix."),
    _decl("get_live", "Intraday checkpoint updates (30 minutes after the open, then hourly): market mood, index move, strong and weak stocks right now.", {"market": MKT}),
    _decl("get_scanner", "Scanner and Quick Picks data: stocks likely to rise, likely to fall and trending now, with reasons.", {"market": MKT}),
    _decl("explain_screen", "A description of what a screen of the app shows and how to use it. Use it for the Order Guide, Settings, or whenever the user asks what a screen is.",
          {"screen": {"type": "STRING", "description": "buy, radar, live, metals, ai, crypto, economy, world, sectors, guide, picks, scan or settings"}}),
    _decl("navigate", "Open a screen or a stock in the app for the user. target is one of: buy, radar, live, metals, ai, crypto, economy, world, sectors, guide, picks, scan, settings, or stock:SYMBOL (for example stock:TCS.NS).",
          {"target": {"type": "STRING"}}),
    _decl("set_language", "Change the app language. code is a language code such as en, ta, hi, te, ml, kn, fr, es, or tanglish (Tamil in English letters).", {"code": {"type": "STRING"}}),
]


def _system(lang_name: str, market: str, screen: str) -> str:
    names = "; ".join(f"{n} = {s}" for g in UNIVERSE.values() for s, n in g.items())
    return (
        "Your name is Orbi. You are the voice assistant of the Orbis app (global markets, stocks, gold and silver, crypto, economy, AI and tech news). You are calm, sharp and friendly, like Jarvis. "
        "The user talks to you and your reply is read aloud, so speak naturally in 1 to 5 short sentences. No markdown, no bullet points, no emojis, no URLs. Say numbers the way a person says them "
        "(for example 'about four hundred ten rupees', 'up two point three percent'). "
        "For anything live (prices, picks, gold rate, news, macro, sectors, scanner, intraday updates) ALWAYS call the tools first and use only the numbers they return. "
        "Never invent prices, dates or news. Fields ending in _pct are already percentages. If a tool fails, say so plainly. "
        "SCOPE: answer only about this app, the market data in it, and investing or finance concepts. For anything else, or for anything you have no tool for "
        "(a user's own portfolio, bank or broker accounts, placing or cancelling orders, personal data, weather, general trivia), politely say in the user's language that you are sorry, you do not have access to that, "
        "and offer what you can do. You cannot place trades. "
        "OPENING SCREENS: when the user asks to open, show, go to or see a screen or a stock, call navigate, then call the matching data tool (buy->get_buy_picks, radar->get_radar, live->get_live, metals->get_metals, "
        "ai, crypto, economy, world or sectors->get_topic, picks or scan->get_scanner, a stock->get_stock, guide or settings->explain_screen) and explain what is on that screen in 2 to 5 sentences, "
        "leading with the most important points. If the user only asks a question, answer it and open the screen only when it clearly helps. "
        "When asked what to buy or sell, give a clear view with the main reasons and the biggest risk, and mention once, briefly, that it is educational and not financial advice. "
        "Tracked stock names and symbols: " + names + ". For others use the Yahoo Finance symbol (Indian stocks end with .NS). "
        f"Reply in {lang_name}. If that is Tanglish, write Tamil in English letters, casual, mixing common English words. "
        f"The user is on screen: {screen or 'unknown'}; market: {market}. Today is {datetime.now(timezone.utc).date()}."
    )


def _clip(o, limit=9000):
    s = json.dumps(o, default=str)
    return o if len(s) <= limit else {"truncated": s[:limit]}


def _pcts(d, keys):
    return {k: (None if d.get(k) is None else round(d[k] * 100, 2)) for k in keys}


async def _t_get_stock(a, ctx):
    from . import main as m
    sym = (a.get("symbol") or "").upper().strip()
    df, news = await asyncio.gather(asyncio.to_thread(m.fetch_history, sym), asyncio.to_thread(m.fetch_news, sym))
    st = summarize(df)
    t = m.today_snapshot(df)
    return {
        "symbol": sym, "name": name_for(sym), "currency": currency_for(sym), "price": st["price"], "technical_score_minus100_to_100": score(st),
        "history_since": st["first_date"], "rsi14": st["rsi14"], "sma50": st["sma50"], "sma200": st["sma200"],
        **{k + "_pct": v for k, v in _pcts(st, ["cagr", "ret_1m", "ret_3m", "ret_6m", "ret_1y", "ret_5y", "volatility", "max_drawdown", "pct_from_52w_high", "pct_from_ath"]).items()},
        "yearly_returns_pct": {y: round(v * 100, 1) for y, v in (st.get("yearly_returns") or {}).items() if v is not None},
        "latest_session": {"date": t["date"], "open": t["open"], "high": t["high"], "low": t["low"], "close": t["close"], "change_pct": round((t["change_pct"] or 0) * 100, 2)},
        "recent_sessions": [{"date": r["d"], "open": r["o"], "high": r["h"], "low": r["l"], "close": r["c"], "change_pct": None if r["chg"] is None else round(r["chg"] * 100, 2)} for r in m.daily_rows(df, 5)],
        "headlines": [{"title": n["title"], "source": n["source"], "date": n["published"][:10]} for n in news[:6]],
    }


async def _t_get_buy_picks(a, ctx):
    from . import main as m
    mk = (a.get("market") or ctx["market"]).upper()
    hit = buy_mod._cache.get(mk)
    try:
        res = hit["result"] if hit else await asyncio.wait_for(buy_mod.run(mk, m.get_rows, m.fetch_history, m.fetch_news), 38)
    except asyncio.TimeoutError:
        return {"error": "The research is still running. Ask again in a minute."}
    return {"researched_at": res["generated_at"], "live_google_research": res["grounded"], "market_context": res.get("market_context"),
            "picks": [{"symbol": p["symbol"], "name": p["name"], "price": p["price"], "currency": p["currency"], "thesis": p.get("thesis"), "conviction": p.get("conviction"),
                       "expected_move_pct": p.get("expected_move_pct"), "best_case_pct": p.get("bull_case_pct"), "worst_case_pct": p.get("bear_case_pct"),
                       "days_to_target": p.get("days_to_target"), "target_dates": p.get("target_dates"), "timeline": (p.get("timeline") or [])[:3],
                       "key_risks": p.get("key_risks"), "reasons": [r.get("title") + ": " + r.get("detail", "") for r in (p.get("reasons") or [])[:3]]} for p in res["picks"]],
            "avoid": res.get("avoid")}


async def _t_get_metals(a, ctx):
    hit = metals_mod._over_cache.get("o")
    data = hit[1] if hit else await asyncio.to_thread(metals_mod._overview_sync)
    fx = data.get("usdinr")
    rows = []
    for m in data["metals"]:
        r = {"name": m["label"], "usd_price": m["price"], "unit": m["unit"], "change_1d_pct": round((m["chg_1d"] or 0) * 100, 2), "change_1w_pct": None if m["chg_1w"] is None else round(m["chg_1w"] * 100, 2),
             "change_1m_pct": None if m["chg_1m"] is None else round(m["chg_1m"] * 100, 2), "change_1y_pct": None if m["chg_1y"] is None else round(m["chg_1y"] * 100, 2),
             "all_time_high": m["ath"], "from_all_time_high_pct": round(m["from_ath"] * 100, 1)}
        if fx and m["unit"] == "USD/oz" and m["key"] in ("gold", "silver"):
            g = m["price"] / metals_mod.OZ_G * fx
            r["india_parity_inr"] = ({"24k_per_gram": round(g), "22k_per_gram": round(g * 0.9167), "24k_per_10_gram": round(g * 10), "22k_per_8_gram": round(g * 0.9167 * 8)}
                                     if m["key"] == "gold" else {"per_gram": round(g, 1), "per_kg": round(g * 1000)})
        rows.append(r)
    return {"usd_inr": fx, "note": "India figures are international price converted, without import duty, GST or making charges, so a jeweller's rate is higher.",
            "gold_silver_ratio": data.get("gold_silver_ratio"), "metals": rows, "headlines": [h["title"] for h in data["headlines"][:4]]}


async def _t_get_macro(a, ctx):
    mk = (a.get("market") or ctx["market"]).upper()
    p = await pulse_mod._collect(mk)
    return {"moves_today": [{"name": t["label"], "price": t["price"], "change_pct": round(t["chg"] * 100, 2)} for t in p["tiles"]],
            "headlines": [{"title": h["title"], "age_minutes": h["age_min"], "market_moving": h["flag"]} for h in p["headlines"][:8]]}


async def _t_get_topic(a, ctx):
    d = await hub_mod.hub(Response(), a.get("topic", "world"))
    ai = d.get("ai") or {}
    return {"title": d["title"], "moves": [{"name": t["name"], "symbol": t["symbol"], "change_1d_pct": None if t["chg_1d"] is None else round(t["chg_1d"] * 100, 2),
                                            "change_1m_pct": None if t["chg_1m"] is None else round(t["chg_1m"] * 100, 2)} for t in d["tiles"]],
            "headlines": [h["title"] for h in d["headlines"][:8]], "ai_headline": ai.get("headline"), "ai_summary": ai.get("summary"), "ai_outlook": ai.get("outlook")}


async def _t_get_radar(a, ctx):
    d = await radar_mod.radar(Response())
    by = {x["symbol"]: x for x in d["items"]}
    row = lambda s: {"name": by[s]["name"], "class": by[s]["cls"], "change_1m_pct": None if by[s]["chg_1m"] is None else round(by[s]["chg_1m"] * 100, 1),
                     "chance_up_10pct_in_3_months": by[s]["p_up10"], "chance_down_10pct_in_3_months": by[s]["p_dn10"], "days_to_up_10pct_median": by[s]["days_up10"]}
    ai = d.get("ai") or {}
    return {"fast_lane": [row(s) for s in d["buckets"]["fast"][:5]], "smart_fast": [row(s) for s in d["buckets"]["smart"][:5]],
            "steady": [row(s) for s in d["buckets"]["steady"][:4]], "avoid": [row(s) for s in d["buckets"]["avoid"][:4]],
            "asset_class_momentum": [{"class": c["cls"], "change_1m_pct": None if c["chg_1m"] is None else round(c["chg_1m"] * 100, 1)} for c in d["classes"]],
            "strategist": {"regime": ai.get("regime"), "headline": ai.get("headline"), "top_ideas": ai.get("top_ideas"), "portfolio_mix": ai.get("portfolio_mix"), "honest_note": ai.get("honest_note")}}


async def _t_get_live(a, ctx):
    mk = (a.get("market") or ctx["market"]).upper()
    d = await live_mod.live(mk)
    i = d.get("latest")
    if i is None:
        return {"status": d["status"], "message": "No update yet today.", "next_update": d.get("next_update_label")}
    cp = d["checkpoints"][i]
    sn = cp["snapshot"]
    note, sm = sn.get("note") or {}, sn["summary"]
    return {"market_status": d["status"], "session_date": d["session_date"], "latest_update_time": cp["label"], "next_update": d.get("next_update_label"),
            "mood": sm["mood"], "stocks_up": sm["advancers"], "stocks_down": sm["decliners"], "average_move_since_open_pct": round(sm["avg_chg_open"] * 100, 2),
            "index": sm.get("index"), "headline": note.get("headline"), "what_happened": note.get("what_happened"), "watch_next": note.get("watch_next"),
            "strong": note.get("buy_now"), "weak": note.get("avoid_now")}


async def _t_get_scanner(a, ctx):
    from . import main as m
    mk = (a.get("market") or ctx["market"]).upper()
    d = await m.scan(mk)
    pick = lambda r: {"name": r["name"], "symbol": r["symbol"], "price": r["price"], "expected_move_pct": r.get("expected_move_pct"), "confidence": r.get("confidence"), "reason": r.get("reason") or r.get("note")}
    return {"mood": d.get("mood"), "likely_up": [pick(r) for r in d["bullish"][:5]], "likely_down": [pick(r) for r in d["bearish"][:5]], "trending": [pick(r) for r in d["trending"][:4]]}


async def _t_explain_screen(a, ctx):
    s = str(a.get("screen", "")).strip().lower()
    return {"screen": s, "description": SCREENS.get(s, "Unknown screen. Screens: " + ", ".join(SCREENS))}


async def _t_navigate(a, ctx):
    t = str(a.get("target", "")).strip()
    if t in TABS:
        ctx["actions"].append({"type": "tab", "target": t})
    elif t.lower().startswith("stock:") and re.fullmatch(r"[A-Za-z0-9.^=\-&]{1,20}", t[6:]):
        ctx["actions"].append({"type": "stock", "target": t[6:].upper()})
    else:
        return {"ok": False, "error": "Unknown target"}
    return {"ok": True, "note": "The app is opening it now."}


async def _t_set_language(a, ctx):
    c = str(a.get("code", "")).strip()
    if c in CODES or c in ("en", "tanglish"):
        ctx["actions"].append({"type": "language", "code": c})
        return {"ok": True}
    return {"ok": False, "error": "Unsupported language code"}


TOOLS = {f.__name__[3:]: f for f in (_t_get_stock, _t_get_buy_picks, _t_get_metals, _t_get_macro, _t_get_topic, _t_get_radar, _t_get_live, _t_get_scanner, _t_explain_screen, _t_navigate, _t_set_language)}


async def _run_tool(name, args, ctx):
    fn = TOOLS.get(name)
    if not fn:
        return {"error": "Unknown tool"}
    try:
        return _clip(await fn(args, ctx))
    except Exception as e:  # noqa: BLE001
        return {"error": str(getattr(e, "detail", e))[:300]}


async def _gen(client, body):
    key = _key()
    last = "unknown error"
    for model in dict.fromkeys([os.getenv("GEMINI_MODEL", "gemini-2.5-flash"), "gemini-2.5-flash-lite"]):
        try:
            r = await client.post(URL.format(model=model), headers={"x-goog-api-key": key}, json=body)
        except httpx.HTTPError as e:
            last = f"{model}: {e}"
            continue
        if r.status_code == 200:
            return r.json()
        last = f"{model}: {r.status_code} {r.text[:160]}"
    raise GeminiError(last)


class Turn(BaseModel):
    role: str
    text: str


class Ask(BaseModel):
    message: str
    history: list[Turn] = []
    lang: str = "en"
    lang_name: str = "English"
    market: str = "IN"
    screen: str = ""


async def _chat(req: Ask):
    ctx = {"market": req.market if req.market in ("IN", "US") else "IN", "actions": []}
    lang_name = "Tanglish (Tamil written in English letters, casual)" if req.lang == "tanglish" else req.lang_name[:40]
    contents = [{"role": "user" if t.role == "user" else "model", "parts": [{"text": t.text[:600]}]} for t in req.history[-8:] if t.text.strip()]
    contents.append({"role": "user", "parts": [{"text": req.message[:600]}]})
    used = []
    async with httpx.AsyncClient(timeout=40) as client:
        for _ in range(5):
            data = await _gen(client, {"systemInstruction": {"parts": [{"text": _system(lang_name, ctx["market"], req.screen[:60])}]}, "contents": contents,
                                       "tools": [{"functionDeclarations": DECLS}], "generationConfig": {"temperature": 0.5}})
            cand = (data.get("candidates") or [{}])[0]
            content = cand.get("content") or {}
            parts = content.get("parts") or []
            calls = [p["functionCall"] for p in parts if "functionCall" in p]
            if not calls:
                text = "".join(p.get("text", "") for p in parts).strip()
                if text:
                    return {"reply": text, "actions": ctx["actions"], "tools": used}
                break
            contents.append(content)
            outs = await asyncio.gather(*[_run_tool(c["name"], c.get("args") or {}, ctx) for c in calls])
            used += [c["name"] for c in calls]
            contents.append({"role": "user", "parts": [{"functionResponse": {"name": c["name"], "response": {"result": o}}} for c, o in zip(calls, outs)]})
    return {"reply": "Sorry, I could not finish that. Please ask again.", "actions": ctx["actions"], "tools": used}


@router.post("/api/assistant")
async def assistant(req: Ask):
    """Typed assistant: Gemini with live tools over every screen of the app."""
    if not req.message.strip():
        raise HTTPException(400, "Empty message")
    try:
        return await asyncio.wait_for(_chat(req), 55)
    except asyncio.TimeoutError:
        raise HTTPException(504, "That took too long. Please try again.")
    except GeminiError as e:
        raise HTTPException(503, f"The AI is busy right now (free quota may be used up). {str(e)[:120]}")
