import json
import os
import re

import httpx

URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


class GeminiError(Exception):
    pass


async def ask_json(prompt: str, system: str) -> dict:
    key = os.getenv("GEMINI_API_KEY")
    if not key:
        raise GeminiError("GEMINI_API_KEY is not set")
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
        text = "".join(p.get("text", "") for p in parts).strip()
        text = re.sub(r"^```(?:json)?|```$", "", text, flags=re.M).strip()
        return json.loads(text)
    except (KeyError, IndexError, ValueError) as e:
        raise GeminiError("Could not parse Gemini response") from e
