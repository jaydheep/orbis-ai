import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Lock, Mic as MicIcon, Settings as SettingsIcon, Type, Volume2, VolumeX, X } from "lucide-react";
import { Mic, encodeWav, loadPrefs, savePrefs, ttsLangFor } from "../voiceEngine.js";
import { hasVoiceprint, verify } from "../voiceprint.js";
import { tamilToLatin } from "../translit.js";
import { LANGS } from "../i18n.js";
import "../voice.css";

const BASE = import.meta.env.VITE_API_URL || "";
const HELLO = {
  en: "Hi, I'm Orbi. I'm listening.", tanglish: "Sollunga, naan Orbi. Kettukittu irukken.",
  ta: "சொல்லுங்கள், நான் ஆர்பி. கேட்கிறேன்.", hi: "नमस्ते, मैं ऑर्बी हूँ। बोलिए, मैं सुन रहा हूँ।",
  te: "చెప్పండి, నేను ఆర్బీ. వింటున్నాను.", ml: "പറയൂ, ഞാൻ ഒർബി. കേൾക്കുന്നു.",
  kn: "ಹೇಳಿ, ನಾನು ಆರ್ಬಿ. ಕೇಳುತ್ತಿದ್ದೇನೆ.", fr: "Bonjour, je suis Orbi. Je vous écoute.", es: "Hola, soy Orbi. Te escucho.", de: "Hallo, ich bin Orbi. Ich höre zu.",
};
const clean = (t) => t.replace(/https?:\S+/g, "").replace(/[*_`#>~]/g, "").replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").replace(/\s+/g, " ").trim();
function chunks(t) {
  const parts = t.match(/[^.!?।。]+[.!?।。]*/g) || [t];
  const out = [];
  let cur = "";
  parts.forEach((p) => { if ((cur + p).length > 180 && cur) { out.push(cur); cur = p; } else cur += p; });
  if (cur.trim()) out.push(cur);
  return out;
}
function pickVoice(lang, name) {
  const vs = window.speechSynthesis?.getVoices?.() || [];
  const byName = name && vs.find((v) => v.name === name && v.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
  if (byName) return byName;
  const l = lang.toLowerCase();
  const exact = vs.filter((v) => v.lang.replace("_", "-").toLowerCase() === l);
  const pool = exact.length ? exact : vs.filter((v) => v.lang.toLowerCase().startsWith(l.slice(0, 2)));
  return pool.find((v) => /google|natural|neural|online/i.test(v.name)) || pool[0] || null;
}

// Compact assistant: it stays where you tapped, the app stays visible and usable behind it, and it opens screens for you when asked.
export default function Voice({ market, lang, screen, onAction }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("starting");
  const [cap, setCap] = useState({ heard: "", reply: "" });
  const [err, setErr] = useState("");
  const [prefs, setPrefs] = useState(loadPrefs());
  const [lockOn, setLockOn] = useState(false);
  const [expand, setExpand] = useState(false);

  const micRef = useRef(null);
  const orbRef = useRef(null);
  const histRef = useRef([]);
  const prefsRef = useRef(prefs);
  const openRef = useRef(false);
  const wake = useRef(null);
  const ctxRef = useRef({});
  prefsRef.current = prefs; openRef.current = open;
  ctxRef.current = { market, lang, screen, onAction };

  const stopSpeak = () => { try { window.speechSynthesis?.cancel(); } catch { /* ignore */ } };
  const listen = () => { if (!openRef.current || !micRef.current) return; micRef.current.resume(); setStatus("listening"); };

  const speak = (text, done) => {
    let t = clean(text);
    const synth = window.speechSynthesis;
    if (!t || !synth || prefsRef.current.muted) { done?.(); return; }
    synth.cancel();
    micRef.current?.pause();
    setStatus("speaking");
    let tl = ttsLangFor(t, ctxRef.current.lang);
    let voice = pickVoice(tl, prefsRef.current.voiceName);
    // No Tamil voice installed: read the Tamil as English letters so it is still spoken.
    if (!voice && tl.startsWith("ta")) { t = tamilToLatin(t); tl = "en-IN"; voice = pickVoice(tl, prefsRef.current.voiceName); }
    const list = chunks(t);
    list.forEach((c, i) => {
      const u = new SpeechSynthesisUtterance(c);
      u.lang = tl; u.rate = prefsRef.current.rate; u.pitch = 1;
      if (voice) u.voice = voice;
      if (i === list.length - 1) { u.onend = () => setTimeout(() => done?.(), 250); u.onerror = () => done?.(); }
      synth.speak(u);
    });
  };

  const handleSegment = async (samples) => {
    micRef.current?.pause();
    const p = prefsRef.current;
    if (p.lock && hasVoiceprint()) {
      setStatus("verifying");
      const v = verify(samples, p.sens);
      if (!v.ok) { setStatus("rejected"); setTimeout(listen, 1300); return; }
    }
    setStatus("thinking"); setErr("");
    try {
      const c = ctxRef.current;
      const r = await fetch(`${BASE}/api/voice`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audio: encodeWav(samples), history: histRef.current.slice(-8), lang: c.lang, lang_name: LANGS.find((l) => l[0] === c.lang)?.[1] || "English", market: c.market, screen: c.screen }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.detail || r.statusText);
      if (!openRef.current) return;
      if (j.ignore) { listen(); return; }
      setCap({ heard: j.heard || "", reply: j.reply }); setExpand(false);
      histRef.current.push({ role: "user", text: j.heard || "(spoken)" }, { role: "assistant", text: j.reply });
      (j.actions || []).forEach((a) => c.onAction(a)); // open the screen first, then explain it out loud
      speak(j.reply, listen);
    } catch (e) {
      setErr(e.message); setStatus("idle");
      setTimeout(listen, 2500);
    }
  };

  const init = async () => {
    setStatus("starting"); setErr(""); setCap({ heard: "", reply: "" }); histRef.current = [];
    const p = loadPrefs();
    setPrefs(p); setLockOn(p.lock && hasVoiceprint());
    try {
      const m = new Mic({ silenceMs: p.silence, maxMs: 14000, onSegment: handleSegment, onLevel: (r) => orbRef.current?.style.setProperty("--lv", Math.min(1, r * 14).toFixed(2)) });
      await m.start();
      m.pause();
      micRef.current = m;
    } catch {
      setErr("I cannot use the microphone. Allow microphone access for this site in your browser settings, then tap the orb.");
      setStatus("idle");
      return;
    }
    try { wake.current = await navigator.wakeLock?.request("screen"); } catch { /* ignore */ }
    const sp = HELLO[ctxRef.current.lang] || HELLO.en;
    setCap({ heard: "", reply: sp });
    speak(sp, listen);
  };

  const teardown = () => {
    stopSpeak();
    try { micRef.current?.stop(); } catch { /* ignore */ }
    micRef.current = null;
    try { wake.current?.release(); } catch { /* ignore */ }
  };
  const close = () => { teardown(); setOpen(false); };

  useEffect(() => {
    if (!open) return undefined;
    init();
    const onKey = (e) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); teardown(); };
  }, [open]);

  const toggle = (k) => { const n = { ...prefs, [k]: !prefs[k] }; setPrefs(n); savePrefs(n); if (k === "muted" && n.muted) { stopSpeak(); if (status === "speaking") listen(); } };
  const tapOrb = () => {
    if (status === "speaking") { stopSpeak(); listen(); }
    else if (status === "listening") micRef.current?.flush();
    else if (status === "idle" && !micRef.current) init();
  };

  const label = { starting: "Starting the microphone...", listening: "Listening", verifying: "Checking your voice...", rejected: "Not recognised as your voice", thinking: "Thinking...", speaking: "Speaking", idle: "Tap the orb to start" }[status] || "Listening";

  if (!open) {
    return (<button className="vo-fab notranslate" translate="no" onClick={() => setOpen(true)} aria-label="Talk to the voice assistant" title="Talk to Orbi"><span className="vo-fab-orb" /><MicIcon size={22} /></button>);
  }

  return (
    <div className="vo-card" role="dialog" aria-label="Voice assistant">
      <div className="vo-row">
        <div ref={orbRef} className={`vo-mini ${status}`} onClick={tapOrb} role="button" aria-label="Assistant">
          <div className="vo-ring r1" /><div className="vo-ring r2" />
          <div className="vo-core">{status === "speaking" ? <span className="vo-wave"><i /><i /><i /><i /><i /></span> : status === "rejected" ? <X size={22} /> : <MicIcon size={22} />}</div>
        </div>
        <div className="vo-info">
          <div className={`vo-st ${status}`}>{label}{lockOn && <span className="vo-lk"><Lock size={11} /> locked to your voice</span>}</div>
          {prefs.captions && (cap.heard || cap.reply) && (
            <div className={`vo-cap notranslate ${expand ? "x" : ""}`} translate="no" onClick={() => setExpand(!expand)}>
              {cap.heard && <p className="h">“{cap.heard}”</p>}
              {cap.reply && <p className="r">{cap.reply}</p>}
            </div>
          )}
        </div>
        <button className="vo-x2" onClick={close} aria-label="Close"><X size={18} /></button>
      </div>
      {err && <div className="vo-err"><AlertTriangle size={15} /> {err}</div>}
      <div className="vo-tools">
        <button onClick={() => toggle("muted")} className={prefs.muted ? "off" : ""} aria-label="Mute replies">{prefs.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button>
        <button onClick={() => toggle("captions")} className={prefs.captions ? "" : "off"} aria-label="Captions"><Type size={16} /></button>
        <button onClick={() => { close(); onAction({ type: "tab", target: "settings" }); }} aria-label="Voice settings"><SettingsIcon size={16} /></button>
        <small>Say “open gold”, “today's best stocks”, “analyse Reliance”... in any language</small>
      </div>
    </div>
  );
}
