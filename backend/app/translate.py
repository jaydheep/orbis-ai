import asyncio
import json
import os

import httpx
from fastapi import HTTPException
from pydantic import BaseModel

from . import gemini
from .live import router

# Languages the site can be shown in (Google Translate codes). "en" needs no translation.
CODES = set(
    "af sq am ar hy as ay az bm eu be bn bho bs bg ca ceb ny zh-CN zh-TW co hr cs da dv doi nl eo et ee tl fi fr fy gl ka de el gn gu ht ha haw he hi hmn hu is ig ilo "
    "id ga it ja jv kn kk km rw gom ko kri ku ckb ky lo la lv ln lt lg lb mk mai mg ms ml mt mi mr mni-Mtei lus mn my ne no or om ps fa pl pt pa qu ro ru sm sa gd nso sr st "
    "sn sd si sk sl so es su sw sv tg ta tt te th ti ts tr tk ak uk ur ug uz vi cy xh yi yo zu".split()
)
_GTX = {"he": "iw", "jv": "jw"}  # the free web endpoint still uses the older codes for these
_cache: dict = {}


class Req(BaseModel):
    lang: str
    texts: list[str]


async def _cloud(client: httpx.AsyncClient, key: str, lang: str, texts: list[str]):
    out = []
    for i in range(0, len(texts), 100):
        r = await client.post("https://translation.googleapis.com/language/translate/v2", params={"key": key},
                              json={"q": texts[i:i + 100], "target": lang, "source": "en", "format": "text"})
        r.raise_for_status()
        out += [t["translatedText"] for t in r.json()["data"]["translations"]]
    return out


async def _gtx(client: httpx.AsyncClient, lang: str, texts: list[str]):
    sem = asyncio.Semaphore(10)

    async def one(t):
        async with sem:
            try:
                r = await client.get("https://translate.googleapis.com/translate_a/single",
                                     params={"client": "gtx", "sl": "en", "tl": _GTX.get(lang, lang), "dt": "t", "q": t})
                r.raise_for_status()
                return "".join(seg[0] for seg in r.json()[0] if seg and seg[0])
            except Exception:  # noqa: BLE001
                return None

    return await asyncio.gather(*[one(t) for t in texts])


async def _gemini(lang: str, texts: list[str]):
    prompt = (f"Translate each UI string from English to the language with code '{lang}'. Keep numbers, tickers, currency symbols and brand names "
              f"unchanged. Return JSON {{\"t\": [...]}} with exactly {len(texts)} strings in the same order.\n{json.dumps(texts)}")
    d = await gemini.ask_json(prompt, "You are a precise UI translator. Respond with valid JSON only.")
    t = d.get("t")
    return t if isinstance(t, list) and len(t) == len(texts) else [None] * len(texts)


@router.post("/api/translate")
async def translate(req: Req):
    """Translate interface text. Uses the Google Cloud Translation API when GOOGLE_TRANSLATE_API_KEY is set,
    otherwise Google's free web endpoint. Gemini is used only if TRANSLATE_WITH_GEMINI=1 (it shares the free quota)."""
    lang = req.lang
    if lang not in CODES:
        raise HTTPException(400, "Unsupported language")
    texts = [t[:1500] for t in req.texts[:120]]
    out = [_cache.get((lang, t)) for t in texts]
    todo = [i for i, v in enumerate(out) if v is None]
    provider = "cache"
    if todo:
        src = [texts[i] for i in todo]
        res, provider = None, None
        async with httpx.AsyncClient(timeout=15, headers={"User-Agent": "Mozilla/5.0 StockOracle"}) as client:
            key = os.getenv("GOOGLE_TRANSLATE_API_KEY")
            if key:
                try:
                    res, provider = await _cloud(client, key, lang, src), "google-cloud"
                except Exception:  # noqa: BLE001
                    res = None
            if res is None:
                res, provider = await _gtx(client, lang, src), "google-web"
        if os.getenv("TRANSLATE_WITH_GEMINI") == "1" and sum(r is None for r in res) > len(res) // 2:
            try:
                res, provider = await _gemini(lang, src), "gemini"
            except Exception:  # noqa: BLE001
                pass
        if all(r is None for r in res):
            raise HTTPException(503, "Translation service is busy. Try again in a minute (add GOOGLE_TRANSLATE_API_KEY on the backend for a reliable service).")
        if len(_cache) > 40000:
            _cache.clear()
        for i, r in zip(todo, res):
            if r:
                out[i] = r
                _cache[(lang, texts[i])] = r
    return {"lang": lang, "texts": out, "provider": provider}
