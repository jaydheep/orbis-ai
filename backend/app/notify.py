import asyncio
import hashlib
import hmac
import json
import os
import re
import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import httpx
from fastapi import Header, HTTPException, Request
from pydantic import BaseModel

from .admin import STORE
from .live import router

GROUPS = [
    ("stocks", "Stocks", [("stocks_update", "Live market update: mood, index, strong and weak stocks"), ("stocks_movers", "Top gainers and losers"), ("stocks_picks", "AI top stock picks")]),
    ("metals", "Gold & Silver", [("gold", "Gold rate"), ("silver", "Silver rate")]),
    ("crypto", "Crypto", [("crypto", "Bitcoin, Ethereum and Solana prices")]),
    ("economy", "Economy", [("macro", "Oil, rupee, bond yield and volatility")]),
    ("world", "World Markets", [("world", "Global index moves")]),
    ("sectors", "Sectors", [("sectors", "Leading and lagging sectors")]),
    ("ai", "Tech & AI", [("ai_news", "Top AI headlines")]),
]
TOPIC_IDS = {i for _, _, items in GROUPS for i, _ in items}
STOCK_TOPICS = {"stocks_update", "stocks_movers", "stocks_picks"}
PHONE = re.compile(r"^\+[1-9]\d{7,14}$")


# ---------- provider (Twilio). Swap these four functions to use another SMS provider. ----------
def _verify_cfg():
    sid, tok, va = os.getenv("TWILIO_ACCOUNT_SID"), os.getenv("TWILIO_AUTH_TOKEN"), os.getenv("TWILIO_VERIFY_SID")
    return (sid, tok, va) if sid and tok and va else None


def _can_send():
    return bool(_verify_cfg() and (os.getenv("TWILIO_FROM") or os.getenv("TWILIO_MESSAGING_SID")))


def _terr(r):
    try:
        return r.json().get("message", r.text)[:200]
    except Exception:  # noqa: BLE001
        return r.text[:200]


async def otp_start(phone: str):
    sid, tok, va = _verify_cfg()
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.post(f"https://verify.twilio.com/v2/Services/{va}/Verifications", data={"To": phone, "Channel": "sms"}, auth=(sid, tok))
    if r.status_code >= 300:
        raise HTTPException(502, f"The SMS provider refused: {_terr(r)}")


async def otp_check(phone: str, code: str) -> bool:
    sid, tok, va = _verify_cfg()
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.post(f"https://verify.twilio.com/v2/Services/{va}/VerificationCheck", data={"To": phone, "Code": code}, auth=(sid, tok))
    if r.status_code == 404:
        raise HTTPException(400, "That code expired or was never requested. Ask for a new code.")
    if r.status_code >= 300:
        raise HTTPException(502, f"The SMS provider refused: {_terr(r)}")
    return r.json().get("status") == "approved"


async def send_message(phone: str, body: str, channel: str = "sms"):
    sid, tok, _ = _verify_cfg()
    data = {"To": f"whatsapp:{phone}" if channel == "whatsapp" else phone, "Body": body[:1500]}
    if channel == "whatsapp":
        data["From"] = "whatsapp:" + os.getenv("TWILIO_WHATSAPP_FROM", "+14155238886")
    elif os.getenv("TWILIO_MESSAGING_SID"):
        data["MessagingServiceSid"] = os.getenv("TWILIO_MESSAGING_SID")
    else:
        data["From"] = os.getenv("TWILIO_FROM")
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.post(f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json", data=data, auth=(sid, tok))
    if r.status_code >= 300:
        raise HTTPException(502, f"The SMS provider refused: {_terr(r)}")


# ---------- helpers ----------
def _secret() -> bytes:
    return (os.getenv("NOTIFY_SECRET") or os.getenv("ADMIN_SECRET") or os.getenv("ADMIN_PASSWORD") or os.getenv("TWILIO_AUTH_TOKEN") or "").encode()


def _sig(sid: str) -> str:
    return hmac.new(_secret(), sid.encode(), hashlib.sha256).hexdigest()[:40]


def _mask(p: str) -> str:
    return f"{p[:3]} ••••• ••{p[-3:]}"


def _public(s: dict) -> dict:
    return {k: s.get(k) for k in ("enabled", "topics", "market", "tz", "channel", "start", "end", "created")} | {"phone_masked": _mask(s["phone"])}


def _need_ready():
    if not _verify_cfg():
        raise HTTPException(503, "Phone updates are not set up yet: the SMS provider keys are missing on the backend.")
    if not STORE.persistent:
        raise HTTPException(503, "Phone updates need permanent storage. Connect Upstash Redis to the backend first.")
    if not _secret():
        raise HTTPException(503, "Set NOTIFY_SECRET on the backend.")


async def _limit(key: str, n: int, ttl: int):
    v = (await STORE.run([["INCR", key], ["EXPIRE", key, ttl]]))[0]
    if int(v or 0) > n:
        raise HTTPException(429, "Too many tries. Please wait a while and try again.")


async def _load(sid: str):
    raw = await STORE.cmd("GET", f"sub:{sid}")
    return json.loads(raw) if raw else None


async def _auth(authorization: str | None):
    tok = (authorization or "").removeprefix("Bearer ").strip()
    sid, _, sig = tok.partition(".")
    if not sid or not sig or not hmac.compare_digest(sig, _sig(sid)):
        return None
    return await _load(sid)


async def _need_sub(authorization: str | None):
    _need_ready()
    s = await _auth(authorization)
    if not s:
        raise HTTPException(401, "Please verify your number again.")
    return s


def _ip(request: Request) -> str:
    return (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "x")).split(",")[0].strip()


# ---------- public API ----------
@router.get("/api/notify/status")
async def status():
    miss = []
    if not _verify_cfg():
        miss.append("TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_VERIFY_SID")
    if not (os.getenv("TWILIO_FROM") or os.getenv("TWILIO_MESSAGING_SID")):
        miss.append("TWILIO_FROM (or TWILIO_MESSAGING_SID)")
    if not STORE.persistent:
        miss.append("Upstash Redis (UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN)")
    if not os.getenv("CRON_SECRET"):
        miss.append("CRON_SECRET")
    return {"can_verify": bool(_verify_cfg() and STORE.persistent), "can_send": _can_send() and STORE.persistent and bool(os.getenv("CRON_SECRET")), "missing": miss,
            "groups": [{"id": g, "label": label, "items": [{"id": i, "label": t} for i, t in items]} for g, label, items in GROUPS]}


class PhoneIn(BaseModel):
    phone: str


class CodeIn(BaseModel):
    phone: str
    code: str


def _phone(p: str) -> str:
    p = re.sub(r"[\s\-()]", "", p)
    if not PHONE.match(p):
        raise HTTPException(400, "Enter the number with the country code, for example +919876543210.")
    return p


@router.post("/api/notify/otp/send")
async def send_code(body: PhoneIn, request: Request):
    _need_ready()
    phone = _phone(body.phone)
    await _limit(f"rl:otp:{hashlib.sha256(phone.encode()).hexdigest()[:20]}", 4, 3600)
    await _limit(f"rl:otpip:{_ip(request)}", 10, 3600)
    await otp_start(phone)
    return {"ok": True, "sent_to": _mask(phone)}


@router.post("/api/notify/otp/verify")
async def verify_code(body: CodeIn, request: Request, authorization: str = Header(None)):
    """Checks the code. With a valid subscription token this replaces the saved number (editing), otherwise it signs in or creates the subscription."""
    _need_ready()
    phone = _phone(body.phone)
    h = hashlib.sha256(phone.encode()).hexdigest()
    await _limit(f"rl:chk:{h[:20]}", 10, 3600)
    if not await otp_check(phone, re.sub(r"\D", "", body.code)):
        raise HTTPException(400, "That code is not correct.")
    cur = await _auth(authorization)
    owner = await STORE.cmd("GET", f"phone:{h}")
    if cur:
        if owner and owner != cur["id"]:
            raise HTTPException(409, "That number is already used by another subscription.")
        old = hashlib.sha256(cur["phone"].encode()).hexdigest()
        cur["phone"] = phone
        await STORE.run([["DEL", f"phone:{old}"], ["SET", f"phone:{h}", cur["id"]], ["SET", f"sub:{cur['id']}", json.dumps(cur)]])
        sub = cur
    elif owner and await _load(owner):
        sub = await _load(owner)
    else:
        sid = secrets.token_hex(8)
        sub = {"id": sid, "phone": phone, "created": datetime.now(timezone.utc).isoformat(), "enabled": True, "topics": {}, "market": "IN",
               "tz": "Asia/Kolkata", "channel": "sms", "start": 8, "end": 22}
        await STORE.run([["SET", f"sub:{sid}", json.dumps(sub)], ["SET", f"phone:{h}", sid], ["SADD", "subs", sid]])
    return {"token": f"{sub['id']}.{_sig(sub['id'])}", "sub": _public(sub)}


@router.get("/api/notify/me")
async def me(authorization: str = Header(None)):
    return _public(await _need_sub(authorization))


class Prefs(BaseModel):
    topics: dict[str, bool] | None = None
    market: str | None = None
    tz: str | None = None
    channel: str | None = None
    start: int | None = None
    end: int | None = None
    enabled: bool | None = None


@router.put("/api/notify/prefs")
async def save_prefs(p: Prefs, authorization: str = Header(None)):
    s = await _need_sub(authorization)
    if p.topics is not None:
        s["topics"] = {k: bool(v) for k, v in p.topics.items() if k in TOPIC_IDS}
    if p.market in ("IN", "US"):
        s["market"] = p.market
    if p.channel in ("sms", "whatsapp"):
        s["channel"] = p.channel
    if p.tz:
        try:
            ZoneInfo(p.tz)
            s["tz"] = p.tz
        except Exception:  # noqa: BLE001
            raise HTTPException(400, "Unknown time zone")
    if p.start is not None and p.end is not None and 0 <= p.start < p.end <= 24:
        s["start"], s["end"] = p.start, p.end
    if p.enabled is not None:
        s["enabled"] = p.enabled
    await STORE.cmd("SET", f"sub:{s['id']}", json.dumps(s))
    return _public(s)


@router.delete("/api/notify/me")
async def unsubscribe(authorization: str = Header(None)):
    s = await _need_sub(authorization)
    h = hashlib.sha256(s["phone"].encode()).hexdigest()
    await STORE.run([["DEL", f"sub:{s['id']}", f"phone:{h}"], ["SREM", "subs", s["id"]]])
    return {"ok": True}


@router.post("/api/notify/test")
async def test_message(authorization: str = Header(None)):
    s = await _need_sub(authorization)
    if not _can_send():
        raise HTTPException(503, "Sending is not set up yet: add TWILIO_FROM (or TWILIO_MESSAGING_SID) on the backend.")
    await _limit(f"rl:test:{s['id']}", 3, 3600)
    await send_message(s["phone"], "Orbis: this is a test message. Your phone updates are working.", s.get("channel", "sms"))
    return {"ok": True}


# ---------- message builders (plain ASCII so one SMS segment holds as much as possible) ----------
def _p(v, d=1):
    return "n/a" if v is None else f"{v * 100:+.{d}f}%"


def _tiles(items):
    from . import hub

    def one(it):
        c = hub._hist1y(it[0])
        return hub._tile(it, c) if c is not None and len(c) >= 10 else None

    with ThreadPoolExecutor(max_workers=8) as ex:
        return [t for t in ex.map(one, items) if t]


async def m_stocks_update(market):
    from . import live
    d = await live.live(market)
    i = d.get("latest")
    if i is None:
        return None
    cp = d["checkpoints"][i]
    sm = cp["snapshot"]["summary"]
    idx = sm.get("index")
    s = f"Live {cp['label']}: {sm['mood']}. "
    if idx:
        s += f"{idx['name']} {idx['price']:,.0f} ({_p(idx['chg_open'])} since open). "
    s += f"{sm['advancers']} stocks up, {sm['decliners']} down."
    return s


async def m_stocks_movers(market):
    from . import live
    d = await live.live(market)
    i = d.get("latest")
    if i is None:
        return None
    sm = d["checkpoints"][i]["snapshot"]["summary"]
    up = ", ".join(f"{g['name']} {_p(g['chg_open'])}" for g in sm["gainers"][:3])
    dn = ", ".join(f"{g['name']} {_p(g['chg_open'])}" for g in sm["losers"][:3])
    return f"Gainers: {up}. Losers: {dn}."


async def m_stocks_picks(market):
    from . import buy, main
    res = await buy.run(market, main.get_rows, main.fetch_history, main.fetch_news)
    picks = res["picks"][:3]
    if not picks:
        return None
    return "AI picks: " + "; ".join(f"{p['name']} target {p['expected_move_pct']:+.0f}%" if p.get("expected_move_pct") is not None else p["name"] for p in picks) + "."


async def _metals():
    from . import metals
    hit = metals._over_cache.get("o")
    return hit[1] if hit else await asyncio.to_thread(metals._overview_sync)


async def m_gold(market):
    from . import metals
    d = await _metals()
    g = next((m for m in d["metals"] if m["key"] == "gold"), None)
    if not g or not d.get("usdinr"):
        return None
    gram = g["price"] / metals.OZ_G * d["usdinr"]
    return f"Gold: Rs {gram * 10:,.0f} per 10g (24K), Rs {gram * 0.9167 * 8:,.0f} per 8g (22K), {_p(g['chg_1d'])} today. Before duty and GST."


async def m_silver(market):
    from . import metals
    d = await _metals()
    s = next((m for m in d["metals"] if m["key"] == "silver"), None)
    if not s or not d.get("usdinr"):
        return None
    gram = s["price"] / metals.OZ_G * d["usdinr"]
    return f"Silver: Rs {gram:,.1f} per g, Rs {gram * 1000:,.0f} per kg, {_p(s['chg_1d'])} today. Before duty and GST."


async def m_crypto(market):
    t = await asyncio.to_thread(_tiles, [("BTC-USD", "BTC", "$"), ("ETH-USD", "ETH", "$"), ("SOL-USD", "SOL", "$")])
    return "Crypto: " + ", ".join(f"{x['name']} ${x['price']:,.0f} ({_p(x['chg_1d'])})" for x in t) + "." if t else None


async def m_macro(market):
    from . import pulse
    p = await pulse._collect(market)
    keep = [t for t in p["tiles"] if any(k in t["label"] for k in ("Brent", "USD / INR", "US 10Y", "VIX", "Dollar"))]
    return "Macro: " + ", ".join(f"{t['label']} {t['price']:,.2f} ({_p(t['chg'])})" for t in keep[:5]) + "." if keep else None


async def m_world(market):
    t = await asyncio.to_thread(_tiles, [("^GSPC", "S&P 500", ""), ("^IXIC", "Nasdaq", ""), ("^N225", "Nikkei", ""), ("^HSI", "Hang Seng", ""), ("^GDAXI", "DAX", ""), ("^NSEI", "Nifty", "")])
    return "World: " + ", ".join(f"{x['name']} {_p(x['chg_1d'])}" for x in t) + "." if t else None


async def m_sectors(market):
    from . import hub
    t = sorted(await asyncio.to_thread(_tiles, hub.TOPICS["sectors"]["symbols"]), key=lambda x: x["chg_1d"] or 0, reverse=True)
    if len(t) < 6:
        return None
    return "Sectors: leading " + ", ".join(f"{x['name']} {_p(x['chg_1d'])}" for x in t[:3]) + "; lagging " + ", ".join(f"{x['name']} {_p(x['chg_1d'])}" for x in t[-3:]) + "."


async def m_ai_news(market):
    from . import hub
    h = await hub._headlines(hub.TOPICS["ai"])
    return "AI news: " + " | ".join(x["title"][:90] for x in h[:2]) if h else None


BUILDERS = {"stocks_update": m_stocks_update, "stocks_movers": m_stocks_movers, "stocks_picks": m_stocks_picks, "gold": m_gold, "silver": m_silver, "crypto": m_crypto,
            "macro": m_macro, "world": m_world, "sectors": m_sectors, "ai_news": m_ai_news}


async def get_message(topic: str, market: str, key: str):
    """Each message is built once per update slot and shared by every subscriber (and every server instance) through Redis."""
    ck = f"msg:{topic}:{market}:{key}"
    v = await STORE.cmd("GET", ck)
    if v:
        return None if v == "-" else v
    try:
        text = await asyncio.wait_for(BUILDERS[topic](market), 40)
    except Exception:  # noqa: BLE001
        text = None
    await STORE.cmd("SET", ck, text or "-", "EX", 3300 if text else 600)
    return text


@router.post("/api/notify/run")
async def run(x_cron_secret: str = Header(None)):
    """Called every 15 minutes by the scheduler. Sends stock updates at the market checkpoints (30 min after the open, then hourly, then the close)
    and the other topics once an hour inside each person's chosen hours. Every send is de-duplicated, so running it often is safe."""
    from . import buy
    secret = os.getenv("CRON_SECRET")
    if not secret or not hmac.compare_digest(x_cron_secret or "", secret):
        raise HTTPException(401, "Not allowed")
    if not _can_send() or not STORE.persistent:
        raise HTTPException(503, "Sending or storage is not set up")
    ids = await STORE.cmd("SMEMBERS", "subs") or []
    raws = await STORE.run([["GET", f"sub:{i}"] for i in ids]) if ids else []
    subs = [json.loads(r) for r in raws if r]
    now = datetime.now(timezone.utc)
    sem = asyncio.Semaphore(5)
    out = {"subscribers": len(subs), "sent": 0, "errors": []}

    async def one(s):
        topics = [t for t, v in (s.get("topics") or {}).items() if v and t in TOPIC_IDS]
        if not s.get("enabled", True) or not topics:
            return
        market = s.get("market", "IN")
        try:
            local = now.astimezone(ZoneInfo(s.get("tz") or "Asia/Kolkata"))
        except Exception:  # noqa: BLE001
            local = now
        parts, keys = [], []
        st = [t for t in topics if t in STOCK_TOPICS]
        if st:
            latest, _ = buy._slot(market)
            if latest and 0 <= (now - latest).total_seconds() <= 1800:
                for t in st:
                    m = await get_message(t, market, latest.isoformat())
                    if m:
                        parts.append(m)
                if parts:
                    keys.append(f"sent:{s['id']}:st:{latest.isoformat()}")
        other = [t for t in topics if t not in STOCK_TOPICS]
        if other and s.get("start", 8) <= local.hour < s.get("end", 22):
            hk = local.strftime("%Y%m%d%H")
            got = [m for m in [await get_message(t, market, hk) for t in other] if m]
            if got:
                parts += got
                keys.append(f"sent:{s['id']}:ot:{hk}")
        if not parts:
            return
        for k in keys:  # only the first sender of a slot wins, so nobody gets the same update twice
            if not await STORE.cmd("SET", k, "1", "EX", 172800, "NX"):
                return
        async with sem:
            try:
                await send_message(s["phone"], f"Orbis {local.strftime('%H:%M')}\n" + "\n".join(parts), s.get("channel", "sms"))
                out["sent"] += 1
            except HTTPException as e:
                out["errors"].append(f"{s['id'][:4]}: {e.detail}")

    await asyncio.gather(*[one(s) for s in subs])
    return out
