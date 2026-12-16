import json
import os
import re

import httpx

URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


class GeminiError(Exception):
    pass


def _key() -> str:
    key = os.getenv("GEMINI_API_KEY")
    if not key:
        raise GeminiError("GEMINI_API_KEY is not set")
    return key


def _parse(text: str) -> dict:
    text = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.M).strip()
    try:
        return json.loads(text)
    except ValueError:
        a, b = text.find("{"), text.rfind("}")
        if a == -1 or b <= a:
            raise
        return json.loads(text[a : b + 1])


async def ask_json(prompt: str, system: str) -> dict:
    key = _key()
    model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    body = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.4, "responseMimeType": "application/json"},
    }
    try:
        async with httpx.AsyncClient(timeout=90) as client:
            r = await client.post(URL.format(model=model), headers={"x-goog-api-key": key}, json=body)
    except httpx.HTTPError as e:
        raise GeminiError(f"Network error: {e}") from e
    if r.status_code != 200:
        raise GeminiError(f"Gemini {r.status_code}: {r.text[:200]}")
    try:
        parts = r.json()["candidates"][0]["content"]["parts"]
        return _parse("".join(p.get("text", "") for p in parts))
    except (KeyError, IndexError, ValueError) as e:
        raise GeminiError("Could not parse Gemini response") from e


async def ask_grounded(prompt: str, system: str):
    """Gemini with Google Search grounding (live web). Returns (data, sources, queries, model).

    Search grounding cannot be combined with JSON mode, so the JSON is requested in the prompt and parsed.
    Tries GEMINI_GROUNDED_MODEL first, then a lighter model that is also available on the free tier.
    """
    key = _key()
    models = []
    for m in (os.getenv("GEMINI_GROUNDED_MODEL", "gemini-2.5-flash"), "gemini-2.5-flash-lite"):
        if m not in models:
            models.append(m)
    last = "unknown error"
    for model in models:
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "tools": [{"google_search": {}}],
            "generationConfig": {"temperature": 0.3},
        }
        try:
            async with httpx.AsyncClient(timeout=42) as client:
                r = await client.post(URL.format(model=model), headers={"x-goog-api-key": key}, json=body)
        except httpx.HTTPError as e:
            last = f"{model}: network error {e}"
            continue
        if r.status_code != 200:
            last = f"{model}: {r.status_code} {r.text[:160]}"
            continue
        try:
            cand = r.json()["candidates"][0]
            text = "".join(p.get("text", "") for p in cand["content"]["parts"])
            data = _parse(text)
        except (KeyError, IndexError, ValueError):
            last = f"{model}: could not parse response"
            continue
        meta = cand.get("groundingMetadata") or {}
        seen, sources = set(), []
        for ch in meta.get("groundingChunks", []):
            web = ch.get("web") or {}
            if web.get("uri") and web["uri"] not in seen:
                seen.add(web["uri"])
                sources.append({"title": web.get("title") or web["uri"], "uri": web["uri"]})
        return data, sources[:12], meta.get("webSearchQueries", [])[:8], model
    raise GeminiError(last)
