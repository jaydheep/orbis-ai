import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Mic, Send, Sparkles, Square, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { LANGS } from "../i18n.js";
import "../voice.css";

const BASE = import.meta.env.VITE_API_URL || "";
const SR = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
const BCP = { en: "en-IN", tanglish: "ta-IN", ta: "ta-IN", hi: "hi-IN", te: "te-IN", ml: "ml-IN", kn: "kn-IN", bn: "bn-IN", mr: "mr-IN", gu: "gu-IN", pa: "pa-IN", ur: "ur-PK", ar: "ar-SA", fr: "fr-FR", es: "es-ES", de: "de-DE", "zh-CN": "zh-CN", "zh-TW": "zh-TW", ja: "ja-JP", ko: "ko-KR", ru: "ru-RU", pt: "pt-BR", id: "id-ID", it: "it-IT", tr: "tr-TR", nl: "nl-NL", th: "th-TH", vi: "vi-VN", pl: "pl-PL", uk: "uk-UA", he: "he-IL", fa: "fa-IR", sv: "sv-SE", el: "el-GR", ne: "ne-NP", si: "si-LK" };
const SPEAK = [["auto", "Same as app language"], ["en-IN", "English (India)"], ["ta-IN", "Tamil"], ["hi-IN", "Hindi"], ["te-IN", "Telugu"], ["ml-IN", "Malayalam"], ["kn-IN", "Kannada"], ["bn-IN", "Bengali"], ["mr-IN", "Marathi"], ["gu-IN", "Gujarati"], ["pa-IN", "Punjabi"], ["ur-PK", "Urdu"], ["en-US", "English (US)"], ["en-GB", "English (UK)"], ["ar-SA", "Arabic"], ["fr-FR", "French"], ["es-ES", "Spanish"], ["de-DE", "German"], ["zh-CN", "Chinese"], ["ja-JP", "Japanese"], ["ko-KR", "Korean"], ["ru-RU", "Russian"], ["pt-BR", "Portuguese"], ["id-ID", "Indonesian"]];
const CHIPS = ["What are the best stocks to buy today?", "What is the gold rate now?", "How is the market doing right now?", "Analyse Reliance for me", "Which sector is leading?", "Where can I invest for fast growth, and what is the risk?", "What is happening in AI news?", "Open the crypto screen"];
const prefs = () => { try { return JSON.parse(localStorage.getItem("so:voice") || "{}"); } catch { return {}; } };

function clean(t) {
  return t.replace(/https?:\S+/g, "").replace(/[*_`#>~]/g, "").replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").replace(/\s+/g, " ").trim();
}
function chunks(t) {
  const parts = t.match(/[^.!?।。]+[.!?।。]*/g) || [t];
  const out = [];
  let cur = "";
  parts.forEach((p) => { if ((cur + p).length > 180 && cur) { out.push(cur); cur = p; } else cur += p; });
  if (cur.trim()) out.push(cur);
  return out;
}
function pickVoice(lang) {
  const vs = window.speechSynthesis?.getVoices?.() || [];
  const l = lang.toLowerCase();
  const exact = vs.filter((v) => v.lang.replace("_", "-").toLowerCase() === l);
  const pool = exact.length ? exact : vs.filter((v) => v.lang.toLowerCase().startsWith(l.slice(0, 2)));
  return pool.find((v) => /google|natural|neural|online/i.test(v.name)) || pool[0] || null;
}

export default function Voice({ market, lang, screen, onAction }) {
  const p0 = prefs();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState([]);
  const [input, setInput] = useState("");
  const [interim, setInterim] = useState("");
  const [status, setStatus] = useState("idle"); // idle | listening | thinking | speaking
  const [err, setErr] = useState("");
  const [hands, setHands] = useState(p0.hands ?? true);
  const [muted, setMuted] = useState(p0.muted ?? false);
  const [rate, setRate] = useState(p0.rate ?? 1);
  const [spk, setSpk] = useState(p0.spk ?? "auto");
  const [showCfg, setShowCfg] = useState(false);
  const [noVoice, setNoVoice] = useState(false);

  const recRef = useRef(null);
  const msgsRef = useRef([]);
  const handsRef = useRef(hands);
  const mutedRef = useRef(muted);
  const rateRef = useRef(rate);
  const openRef = useRef(false);
  const endRef = useRef(null);
  msgsRef.current = msgs; handsRef.current = hands; mutedRef.current = muted; rateRef.current = rate; openRef.current = open;

  const appBcp = BCP[lang] || "en-IN";
  const recLang = spk === "auto" ? appBcp : spk;
  const ttsLang = lang === "tanglish" && spk === "auto" ? "en-IN" : recLang;
  const langName = LANGS.find((l) => l[0] === lang)?.[1] || "English";

  useEffect(() => { try { localStorage.setItem("so:voice", JSON.stringify({ hands, muted, rate, spk })); } catch { /* ignore */ } }, [hands, muted, rate, spk]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, status, interim]);
  useEffect(() => { window.speechSynthesis?.getVoices?.(); }, []);
  useEffect(() => () => { stopAll(); }, []);

  const stopSpeak = () => { try { window.speechSynthesis?.cancel(); } catch { /* ignore */ } };
  const stopListen = () => { try { recRef.current?.abort(); } catch { /* ignore */ } recRef.current = null; };
  const stopAll = () => { stopSpeak(); stopListen(); setStatus("idle"); };

  const speak = (text) => {
    const t = clean(text);
    const synth = window.speechSynthesis;
    if (!t || !synth) { setStatus("idle"); return; }
    synth.cancel();
    const voice = pickVoice(ttsLang);
    setNoVoice(!voice);
    const list = chunks(t);
    setStatus("speaking");
    list.forEach((c, i) => {
      const u = new SpeechSynthesisUtterance(c);
      u.lang = ttsLang; u.rate = rateRef.current; u.pitch = 1;
      if (voice) u.voice = voice;
      if (i === list.length - 1) {
        u.onend = () => { setStatus("idle"); if (handsRef.current && openRef.current) setTimeout(listen, 350); };
        u.onerror = () => setStatus("idle");
      }
      synth.speak(u);
    });
  };

  const send = async (text) => {
    const t = text.trim();
    if (!t) return;
    stopSpeak(); stopListen();
    const hist = msgsRef.current.slice(-8).map((m) => ({ role: m.role, text: m.text }));
    setMsgs((m) => [...m, { role: "user", text: t }]);
    setInput(""); setInterim(""); setErr(""); setStatus("thinking");
    try {
      const r = await fetch(`${BASE}/api/assistant`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: t, history: hist, lang, lang_name: langName, market, screen }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.detail || r.statusText);
      setMsgs((m) => [...m, { role: "assistant", text: j.reply, tools: j.tools }]);
      (j.actions || []).forEach((a) => onAction(a));
      if (mutedRef.current) setStatus("idle"); else speak(j.reply);
    } catch (e) {
      setErr(e.message); setStatus("idle");
    }
  };

  function listen() {
    if (!SR) { setErr("Voice input is not supported in this browser. Use Chrome on Android or desktop, or type your question."); return; }
    stopSpeak(); stopListen();
    setErr(""); setInterim("");
    const r = new SR();
    r.lang = recLang; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
    let finalText = "";
    r.onstart = () => setStatus("listening");
    r.onresult = (e) => {
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += res[0].transcript; else live += res[0].transcript;
      }
      setInterim(finalText + live);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setErr("Microphone permission is blocked. Allow the microphone for this site in your browser settings.");
      else if (e.error === "network") setErr("Speech recognition needs an internet connection.");
      else if (e.error === "language-not-supported") setErr("This browser cannot recognise that language. Pick another speaking language in the settings.");
      else if (e.error !== "no-speech" && e.error !== "aborted") setErr(`Voice error: ${e.error}`);
    };
    r.onend = () => {
      recRef.current = null;
      if (finalText.trim()) send(finalText); else setStatus((s) => (s === "listening" ? "idle" : s));
    };
    recRef.current = r;
    try { r.start(); } catch { setStatus("idle"); }
  }

  const mic = () => { if (status === "listening") { try { recRef.current?.stop(); } catch { /* ignore */ } } else listen(); };
  const close = () => { stopAll(); setOpen(false); };
  const label = { idle: "Tap the mic and speak", listening: "Listening...", thinking: "Thinking...", speaking: "Speaking..." }[status];

  if (!open) {
    return (<button className="vo-fab notranslate" translate="no" onClick={() => setOpen(true)} aria-label="Open voice assistant" title="Voice assistant"><span className="vo-fab-orb" /><Mic size={22} /></button>);
  }

  return (
    <div className="vo-panel" role="dialog" aria-label="Voice assistant">
      <div className="vo-head">
        <div className="vo-title"><Sparkles size={16} /> <b className="notranslate" translate="no">Oracle</b><small>voice assistant</small></div>
        <div className="vo-hb">
          <button onClick={() => { setMuted(!muted); if (!muted) stopSpeak(); }} title={muted ? "Unmute replies" : "Mute replies"}>{muted ? <VolumeX size={17} /> : <Volume2 size={17} />}</button>
          <button onClick={() => setShowCfg(!showCfg)} className={showCfg ? "on" : ""} title="Voice settings">Aa</button>
          <button onClick={() => { stopAll(); setMsgs([]); }} title="Clear conversation"><Trash2 size={16} /></button>
          <button onClick={close} title="Close"><X size={18} /></button>
        </div>
      </div>

      {showCfg && (
        <div className="vo-cfg">
          <label>I will speak in<select value={spk} onChange={(e) => setSpk(e.target.value)}>{SPEAK.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
          <label>Speech speed {rate.toFixed(1)}x<input type="range" min="0.7" max="1.4" step="0.1" value={rate} onChange={(e) => setRate(+e.target.value)} /></label>
          <label className="vo-chk"><input type="checkbox" checked={hands} onChange={(e) => setHands(e.target.checked)} /> Hands-free: listen again after I answer</label>
          <small className="muted">Replies use the app language ({langName}). Change it in Settings, or just say "switch to Hindi".</small>
        </div>
      )}

      <div className="vo-body">
        {msgs.length === 0 && (
          <div className="vo-intro">
            <p>Hi, I am Oracle. Ask me about any stock, today's best buys, the gold rate, the market mood, news or where to invest, and I will answer out loud. I can also open any screen for you.</p>
            <div className="vo-chips">{CHIPS.map((c) => <button key={c} onClick={() => send(c)}>{c}</button>)}</div>
          </div>
        )}
        <div className="vo-msgs notranslate" translate="no">
          {msgs.map((m, i) => (<div key={i} className={`vo-m ${m.role}`}><span>{m.text}</span>{m.tools?.length > 0 && <small>{[...new Set(m.tools)].map((t) => t.replace("get_", "").replace("_", " ")).join(" · ")}</small>}</div>))}
          {interim && status === "listening" && <div className="vo-m user live"><span>{interim}</span></div>}
          {status === "thinking" && <div className="vo-m assistant"><span className="vo-dots"><i /><i /><i /></span></div>}
          <div ref={endRef} />
        </div>
        {err && <div className="vo-err"><AlertTriangle size={15} /> {err}</div>}
        {noVoice && !muted && <div className="vo-err soft">No voice for this language is installed on your device, so the reply may sound off or stay silent. Install it in your phone's text-to-speech settings.</div>}
      </div>

      <div className="vo-foot">
        <div className={`vo-orb ${status}`} onClick={mic} role="button" aria-label="Microphone">
          <div className="vo-ring r1" /><div className="vo-ring r2" /><div className="vo-core">{status === "speaking" ? <span className="vo-wave"><i /><i /><i /><i /><i /></span> : <Mic size={26} />}</div>
        </div>
        <div className="vo-state">{label}</div>
        {status === "speaking" && <button className="vo-stop" onClick={stopAll}><Square size={13} /> Stop</button>}
        <form className="vo-type" onSubmit={(e) => { e.preventDefault(); send(input); }}>
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Or type your question..." />
          <button type="submit" disabled={!input.trim()} aria-label="Send"><Send size={17} /></button>
        </form>
      </div>
    </div>
  );
}
