import asyncio
import base64
import hashlib
import hmac
import json
import os
import sys
import time
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel

from .live import router
from .store import Store

STORE = Store()
CURRENT = ContextVar("path", default="-")  # the API path being served, so Gemini calls can be attributed to it
STARTED = time.time()
RING: dict = {}
SKIP = ("/api/admin", "/api/config", "/api/health")
TAB_IDS = ["buy", "radar", "live", "metals", "ai", "crypto", "economy", "world", "sectors", "guide", "picks", "scan"]
DEFAULT_CFG = {"announcement": {"active": False, "text": "", "level": "info"}, "flags": {"voice": True, "hidden_tabs": []}, "gemini_daily_limit": 250}
_cfg_cache = {"t": 0, "v": None}
_attempts: dict = {}


def _today():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def group(path: str) -> str:
    p = path.split("/")
    return f"/api/{p[2]}/*" if path.startswith("/api/") and len(p) >= 4 else path


def track(request: Request, status: int, ms: float, msg: str = ""):
    """Called by the middleware in main.py for every request. Counting is best effort and never slows or breaks a response."""
    try:
        if request.method == "OPTIONS" or request.url.path.startswith(SKIP):
            return
        path = group(request.url.path)
        cid = request.headers.get("x-client-id", "")[:64]
        RING.setdefault(path, []).append(ms)
        del RING[path][:-300]
        asyncio.get_running_loop().create_task(STORE.track(_today(), path, status, int(ms), cid))
        if status >= 500 or msg:
            asyncio.get_running_loop().create_task(STORE.log_error({"t": datetime.now(timezone.utc).isoformat(), "path": request.url.path, "status": status, "msg": msg[:200]}))
    except Exception:  # noqa: BLE001
        pass


# Count every Gemini call (and quota hits) by wrapping the HTTP client's post method. One place, no changes to the AI modules.
_orig_post = httpx.AsyncClient.post


async def _post(self, url, *a, **k):
    if "generativelanguage.googleapis.com" not in str(url):
        return await _orig_post(self, url, *a, **k)
    try:
        r = await _orig_post(self, url, *a, **k)
    except Exception:
        asyncio.get_running_loop().create_task(STORE.gem(_today(), group(CURRENT.get()), "err"))
        raise
    out = "ok" if r.status_code == 200 else "429" if r.status_code == 429 else "err"
    asyncio.get_running_loop().create_task(STORE.gem(_today(), group(CURRENT.get()), out))
    return r


httpx.AsyncClient.post = _post


# ---------- auth ----------
def _secret() -> bytes:
    return (os.getenv("ADMIN_SECRET") or os.getenv("ADMIN_PASSWORD") or "").encode()


def _make_token() -> str:
    p = base64.urlsafe_b64encode(json.dumps({"exp": int(time.time()) + 12 * 3600}).encode()).decode().rstrip("=")
    return p + "." + hmac.new(_secret(), p.encode(), hashlib.sha256).hexdigest()


async def admin_required(authorization: str = Header(None)):
    if not os.getenv("ADMIN_PASSWORD"):
        raise HTTPException(503, "Admin is not set up. Add ADMIN_PASSWORD to the backend environment variables and redeploy.")
    try:
        p, sig = (authorization or "").removeprefix("Bearer ").strip().split(".")
        ok = hmac.compare_digest(sig, hmac.new(_secret(), p.encode(), hashlib.sha256).hexdigest())
        exp = json.loads(base64.urlsafe_b64decode(p + "=" * (-len(p) % 4)))["exp"]
    except Exception:  # noqa: BLE001
        raise HTTPException(401, "Please sign in")
    if not ok or exp < time.time():
        raise HTTPException(401, "Session expired, please sign in again")


class Login(BaseModel):
    password: str


@router.post("/api/admin/login")
async def login(body: Login, request: Request):
    if not os.getenv("ADMIN_PASSWORD"):
        raise HTTPException(503, "Admin is not set up. Add ADMIN_PASSWORD to the backend environment variables and redeploy.")
    ip = (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "x")).split(",")[0].strip()
    now = time.time()
    tries = [t for t in _attempts.get(ip, []) if now - t < 600]
    if len(tries) >= 6:
        raise HTTPException(429, "Too many attempts. Wait 10 minutes.")
    if not hmac.compare_digest(body.password.encode(), os.getenv("ADMIN_PASSWORD", "").encode()):
        _attempts[ip] = tries + [now]
        await asyncio.sleep(1)
        raise HTTPException(401, "Wrong password")
    _attempts.pop(ip, None)
    return {"token": _make_token(), "expires_in": 12 * 3600}


# ---------- config ----------
async def get_cfg(fresh=False):
    if not fresh and _cfg_cache["v"] and time.time() - _cfg_cache["t"] < 20:
        return _cfg_cache["v"]
    saved = await STORE.get_cfg() or {}
    cfg = {**DEFAULT_CFG, **saved, "announcement": {**DEFAULT_CFG["announcement"], **saved.get("announcement", {})}, "flags": {**DEFAULT_CFG["flags"], **saved.get("flags", {})}}
    _cfg_cache.update(t=time.time(), v=cfg)
    return cfg


@router.get("/api/config")
async def public_config(response: Response):
    """What every visitor's app reads: the owner's announcement and feature switches."""
    c = await get_cfg()
    response.headers["Cache-Control"] = "public, s-maxage=30, stale-while-revalidate=60"
    a = c["announcement"]
    return {"announcement": a if a.get("active") and a.get("text") else {"active": False}, "flags": c["flags"]}


class CfgIn(BaseModel):
    announcement: dict | None = None
    flags: dict | None = None
    gemini_daily_limit: int | None = None


@router.put("/api/admin/config", dependencies=[Depends(admin_required)])
async def set_config(body: CfgIn):
    cfg = await get_cfg(fresh=True)
    if body.announcement is not None:
        a = body.announcement
        cfg["announcement"] = {"active": bool(a.get("active")), "text": str(a.get("text", ""))[:300], "level": a.get("level") if a.get("level") in ("info", "warn", "critical") else "info"}
    if body.flags is not None:
        f = body.flags
        cfg["flags"] = {"voice": bool(f.get("voice", True)), "hidden_tabs": [t for t in f.get("hidden_tabs", []) if t in TAB_IDS]}
    if body.gemini_daily_limit is not None:
        cfg["gemini_daily_limit"] = max(1, min(100000, body.gemini_daily_limit))
    await STORE.set_cfg(cfg)
    _cfg_cache.update(t=0, v=None)
    return cfg


# ---------- caches ----------
def _age(v):
    now = time.time()
    try:
        if isinstance(v, tuple):
            return now - v[0]
        if isinstance(v, dict):
            if "t" in v:
                return now - v["t"]
            if "result" in v:
                return (datetime.now(timezone.utc) - datetime.fromisoformat(v["result"]["generated_at"])).total_seconds()
    except Exception:  # noqa: BLE001
        return None
    return None


def _caches():
    from . import buy, hub, live, main, metals, pulse, radar, translate
    return {
        "hist": ("Stock price history (Yahoo)", main._hist_cache), "scan": ("Scanner results", main._scan_cache), "rows": ("Stock rows", main._rows_cache),
        "buy": ("Buy research (Gemini + Google)", buy._cache), "metals_px": ("Metal price history", metals._full_cache), "metals_over": ("Metal rates", metals._over_cache),
        "metals_ai": ("Metals AI note", metals._ai_cache), "hub": ("Topic screens", hub._cache), "hub_ai": ("Topic AI briefings", hub._ai_cache),
        "radar": ("Invest Now radar", radar._cache), "radar_ai": ("Radar AI strategist", radar._ai_cache), "macro": ("Macro radar", pulse._raw),
        "macro_ai": ("Macro AI impact", pulse._assess), "translate": ("Translations", translate._cache), "live_bars": ("Live intraday prices", live._bars_cache),
        "live_notes": ("Live AI notes", live._note_cache),
    }


def _cache_report():
    out = []
    for k, (name, d) in _caches().items():
        ages = [a for a in (_age(v) for v in list(d.values())[:200]) if a is not None]
        out.append({"id": k, "name": name, "entries": len(d), "newest_age_s": int(min(ages)) if ages else None})
    return out


# ---------- overview ----------
@router.get("/api/admin/overview", dependencies=[Depends(admin_required)])
async def overview():
    today = datetime.now(timezone.utc).date()
    dates = [str(today - timedelta(days=i)) for i in range(6, -1, -1)]
    days, errors, cfg = await asyncio.gather(STORE.days(dates), STORE.errors(40), get_cfg(fresh=True))
    summary = [{"date": d["date"], "requests": sum(d["req"].values()), "errors": sum(d["err"].values()), "unique": d["uv"],
                "gemini": d["gem"].get("total", 0), "gemini_429": d["gem"].get("429", 0)} for d in days]
    t = days[-1]
    paths = []
    for p, n in sorted(t["req"].items(), key=lambda x: -x[1]):
        cnt = t["ms"].get(p + "|n", 0)
        ring = sorted(RING.get(p, []))
        paths.append({"path": p, "count": n, "errors": t["err"].get(p, 0), "avg_ms": int(t["ms"].get(p + "|sum", 0) / cnt) if cnt else None,
                      "p95_ms": int(ring[int(len(ring) * 0.95)]) if len(ring) >= 5 else None, "gemini": t["gem"].get("p:" + p, 0)})
    gem = {k: v for k, v in t["gem"].items() if not k.startswith("p:")}
    return {
        "now": datetime.now(timezone.utc).isoformat(),
        "instance": {"uptime_s": int(time.time() - STARTED), "region": os.getenv("VERCEL_REGION", "local"), "env": os.getenv("VERCEL_ENV", "local"),
                     "commit": (os.getenv("VERCEL_GIT_COMMIT_SHA") or "")[:7], "python": sys.version.split()[0]},
        "env": {"gemini_key": bool(os.getenv("GEMINI_API_KEY")), "gemini_model": os.getenv("GEMINI_MODEL", "gemini-2.5-flash"),
                "grounded_model": os.getenv("GEMINI_GROUNDED_MODEL", "gemini-2.5-flash"), "translate_key": bool(os.getenv("GOOGLE_TRANSLATE_API_KEY")),
                "translate_gemini": os.getenv("TRANSLATE_WITH_GEMINI") == "1", "origins": os.getenv("ALLOWED_ORIGINS", "*"), "separate_secret": bool(os.getenv("ADMIN_SECRET"))},
        "storage": {"persistent": STORE.persistent, "error": STORE.error},
        "days": summary, "today": {"paths": paths, "gemini": gem}, "caches": _cache_report(), "errors": errors, "config": cfg,
    }


# ---------- actions and tests ----------
class Act(BaseModel):
    action: str
    ids: list[str] = []
    market: str = "IN"


@router.post("/api/admin/action", dependencies=[Depends(admin_required)])
async def action(a: Act):
    if a.action == "clear":
        caches = _caches()
        ids = list(caches) if "all" in a.ids else [i for i in a.ids if i in caches]
        for i in ids:
            caches[i][1].clear()
        return {"ok": True, "cleared": ids}
    if a.action == "rerun_buy":
        from . import buy, main
        mk = a.market if a.market in ("IN", "US") else "IN"
        buy._cache.pop(mk, None)
        try:
            res = await asyncio.wait_for(buy.run(mk, main.get_rows, main.fetch_history, main.fetch_news), 50)
        except asyncio.TimeoutError:
            raise HTTPException(504, "Research is still running. Check again in a minute.")
        return {"ok": True, "grounded": res["grounded"], "picks": [p["symbol"] for p in res["picks"]], "error": res.get("error")}
    raise HTTPException(400, "Unknown action")


class Test(BaseModel):
    what: str


@router.post("/api/admin/test", dependencies=[Depends(admin_required)])
async def test(t: Test):
    t0 = time.time()
    try:
        if t.what == "yahoo":
            import yfinance as yf
            df = await asyncio.to_thread(lambda: yf.Ticker("^NSEI").history(period="5d"))
            detail = f"Nifty last close {float(df['Close'].iloc[-1]):.0f}"
        elif t.what == "news":
            async with httpx.AsyncClient(timeout=8, follow_redirects=True) as c:
                r = await c.get("https://news.google.com/rss/search?q=stock%20market&hl=en-IN&gl=IN&ceid=IN:en")
                r.raise_for_status()
            detail = f"{r.text.count('<item>')} headlines"
        elif t.what == "gemini":
            from . import gemini
            await gemini.ask_json('Return {"ok": true}', "Respond with valid JSON only.")
            detail = "Gemini answered (1 call used)"
        elif t.what == "translate":
            from . import translate
            r = await translate.translate(translate.Req(lang="hi", texts=["Hello"]))
            detail = f"{r['provider']}: {r['texts'][0]}"
        else:
            raise HTTPException(400, "Unknown test")
        return {"ok": True, "ms": int((time.time() - t0) * 1000), "detail": detail}
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "ms": int((time.time() - t0) * 1000), "detail": str(getattr(e, "detail", e))[:200]}
