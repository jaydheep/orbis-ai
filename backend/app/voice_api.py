import asyncio
import re

import httpx
from fastapi import HTTPException
from pydantic import BaseModel

from .assistant import DECLS, Turn, _gen, _run_tool, _system
from .gemini import GeminiError
from .live import router

EXTRA = (
    "IMPORTANT: the user's message arrives as AUDIO because they are speaking to you. Listen carefully; it may be in any language, including Tamil, or Tanglish "
    "(Tamil mixed with English). If there is no clear request or question for you (silence, noise, background talk, a TV, a cough, cut-off words), "
    "reply with exactly [ignore] and nothing else. Otherwise start your reply with [heard: <the user's words, transcribed in the language and script they spoke>] "
    "and then, on the same line, your spoken answer. Always answer in the same language the user spoke (if they spoke Tamil, answer in Tamil script). "
    "Exception: if the app language is Tanglish, answer Tamil or Tanglish speech in Tanglish (Tamil in English letters)."
)


class VoiceAsk(BaseModel):
    audio: str  # base64 WAV, 16 kHz mono
    history: list[Turn] = []
    lang: str = "en"
    lang_name: str = "English"
    market: str = "IN"
    screen: str = ""


def _parse(text: str):
    t = text.strip()
    if not t or t.lower().startswith("[ignore]"):
        return None, ""
    m = re.match(r"^\s*\[heard:\s*(.*?)\]\s*(.*)$", t, re.S | re.I)
    return (m.group(1).strip(), m.group(2).strip()) if m else (None, t)


async def _chat_audio(req: VoiceAsk):
    ctx = {"market": req.market if req.market in ("IN", "US") else "IN", "actions": []}
    lang_name = "Tanglish (Tamil written in English letters, casual)" if req.lang == "tanglish" else req.lang_name[:40]
    contents = [{"role": "user" if t.role == "user" else "model", "parts": [{"text": t.text[:600]}]} for t in req.history[-8:] if t.text.strip()]
    contents.append({"role": "user", "parts": [{"inlineData": {"mimeType": "audio/wav", "data": req.audio}}, {"text": "Respond to what the user just said in the audio."}]})
    system = _system(lang_name, ctx["market"], req.screen[:60]) + " " + EXTRA
    used = []
    async with httpx.AsyncClient(timeout=45) as client:
        for _ in range(5):
            data = await _gen(client, {"systemInstruction": {"parts": [{"text": system}]}, "contents": contents,
                                       "tools": [{"functionDeclarations": DECLS}], "generationConfig": {"temperature": 0.5}})
            content = ((data.get("candidates") or [{}])[0]).get("content") or {}
            parts = content.get("parts") or []
            calls = [p["functionCall"] for p in parts if "functionCall" in p]
            if not calls:
                heard, reply = _parse("".join(p.get("text", "") for p in parts))
                if not reply:
                    return {"ignore": True, "reply": "", "heard": heard, "actions": [], "tools": used}
                return {"ignore": False, "reply": reply, "heard": heard, "actions": ctx["actions"], "tools": used}
            contents.append(content)
            outs = await asyncio.gather(*[_run_tool(c["name"], c.get("args") or {}, ctx) for c in calls])
            used += [c["name"] for c in calls]
            contents.append({"role": "user", "parts": [{"functionResponse": {"name": c["name"], "response": {"result": o}}} for c, o in zip(calls, outs)]})
    return {"ignore": False, "reply": "Sorry, I could not finish that. Please ask again.", "heard": None, "actions": ctx["actions"], "tools": used}


@router.post("/api/voice")
async def voice(req: VoiceAsk):
    """Hands-free voice turn: Gemini listens to the audio itself (any language), decides if it was meant for the assistant, and answers using live tools."""
    if len(req.audio) < 2000:
        raise HTTPException(400, "Audio too short")
    if len(req.audio) > 3_000_000:
        raise HTTPException(413, "Audio too long")
    try:
        return await asyncio.wait_for(_chat_audio(req), 55)
    except asyncio.TimeoutError:
        raise HTTPException(504, "That took too long. Please try again.")
    except GeminiError as e:
        raise HTTPException(503, f"The AI is busy right now (free quota may be used up). {str(e)[:120]}")
