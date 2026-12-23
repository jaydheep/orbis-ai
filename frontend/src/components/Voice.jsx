import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Lock, Mic as MicIcon, Settings as SettingsIcon, Type, Volume2, VolumeX, X } from "lucide-react";
import { Mic, encodeWav, loadPrefs, savePrefs, ttsLangFor } from "../voiceEngine.js";
import { hasVoiceprint, learn, verify } from "../voiceprint.js";
import { FaceWatcher, hasFaceprint } from "../faceid.js";
import { tamilToLatin } from "../translit.js";
import { LANGS } from "../i18n.js";
import "../voice.css";
import "../face.css";

const BASE = import.meta.env.VITE_API_URL || "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
const FACE_LABEL = { loading: "Loading face check...", none: "No face seen", present: "Face not matched", owner: "Face recognised", error: "Face check off" };

// Compact assistant: it stays where you tapped, the app stays visible and usable behind it, and it opens screens for you when asked.
// Who may talk to it: anyone, your voice, your face, or either your face or your voice.
export default function Voice({ market, lang, screen, onAction }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("starting");
  const [cap, setCap] = useState({ heard: "", reply: "" });
  const [err, setErr] = useState("");
  const [prefs, setPrefs] = useState(loadPrefs());
  const [lockLabel, setLockLabel] = useState("");
  const [expand, setExpand] = useState(false);
  const [faceOn, setFaceOn] = useState(false);
  const [faceSt, setFaceSt] = useState("loading");

  const micRef = useRef(null);
  const orbRef = useRef(null);
  const prevRef = useRef(null);
  const watcherRef = useRef(null);
  const faceReady = useRef(Promise.resolve());
  const modeRef = useRef({});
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

  // Is the speaker allowed? Face and voice are checked on the device. In "either" mode a seen face is enough, and when it is
  // hidden the voice can still let you in. When the face is confirmed but the voice did not match, that recording teaches the voice lock.
  const allowed = async (samples) => {
    const m = modeRef.current;
    const p = prefsRef.current;
    const faceActive = m.useFace && !m.faceBroken;
    const voiceActive = m.useVoice || (m.useFace && m.faceBroken && hasVoiceprint());
    if (!faceActive && !voiceActive) return true;
    let faceOk = false;
    let voiceOk = false;
    if (faceActive) {
      await Promise.race([faceReady.current, sleep(8000)]);
      faceOk = watcherRef.current ? await watcherRef.current.isOwner() : false;
    }
    if (voiceActive && !faceOk) voiceOk = verify(samples, p.sens).ok;
    if (faceOk && hasVoiceprint() && !verify(samples, p.sens).ok) learn(samples);
    return (faceActive && faceOk) || (voiceActive && voiceOk);
  };

  const handleSegment = async (samples) => {
    micRef.current?.pause();
    const m = modeRef.current;
    if (m.useFace || m.useVoice) {
      setStatus("verifying");
      if (!(await allowed(samples))) { setStatus("rejected"); setTimeout(listen, 1300); return; }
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
    setPrefs(p);
    const m = {
      useFace: (p.verify === "face" || p.verify === "either") && hasFaceprint(),
      useVoice: (p.verify === "voice" || p.verify === "either") && hasVoiceprint(),
      faceBroken: false,
    };
    modeRef.current = m;
    setFaceOn(m.useFace);
    setLockLabel(m.useFace && m.useVoice ? "face or voice" : m.useFace ? "face" : m.useVoice ? "voice" : "");
    try {
      const mic = new Mic({ silenceMs: p.silence, maxMs: 14000, onSegment: handleSegment, onLevel: (r) => orbRef.current?.style.setProperty("--lv", Math.min(1, r * 14).toFixed(2)) });
      await mic.start();
      mic.pause();
      micRef.current = mic;
    } catch {
      setErr("I cannot use the microphone. Allow microphone access for this site in your browser settings, then tap the orb.");
      setStatus("idle");
      return;
    }
    try { wake.current = await navigator.wakeLock?.request("screen"); } catch { /* ignore */ }
    const sp = HELLO[ctxRef.current.lang] || HELLO.en;
    setCap({ heard: "", reply: sp });
    speak(sp, listen);
    if (m.useFace) {
      setFaceSt("loading");
      faceReady.current = (async () => {
        try {
          const w = new FaceWatcher({ sens: p.sens, onState: (s) => setFaceSt(s.owner ? "owner" : s.present ? "present" : "none") });
          await w.start();
          if (!openRef.current) { w.stop(); return; }
          watcherRef.current = w;
          setFaceSt("none");
        } catch (e) {
          modeRef.current.faceBroken = true;
          setFaceSt("error");
          setErr(`Face check is unavailable (${e.message || "camera or model"}). ${hasVoiceprint() ? "Using your voice instead." : "Everyone is allowed for now."}`);
        }
      })();
    }
  };

  const teardown = () => {
    stopSpeak();
    try { micRef.current?.stop(); } catch { /* ignore */ }
    micRef.current = null;
    try { watcherRef.current?.stop(); } catch { /* ignore */ }
    watcherRef.current = null;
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

  // Show the camera picture in the small face chip once the camera is running.
  useEffect(() => {
    const w = watcherRef.current;
    if (prevRef.current && w?.cam) { prevRef.current.srcObject = w.cam.stream; prevRef.current.play?.().catch(() => {}); }
  }, [faceSt, faceOn]);

  const toggle = (k) => { const n = { ...prefs, [k]: !prefs[k] }; setPrefs(n); savePrefs(n); if (k === "muted" && n.muted) { stopSpeak(); if (status === "speaking") listen(); } };
  const tapOrb = () => {
    if (status === "speaking") { stopSpeak(); listen(); }
    else if (status === "listening") micRef.current?.flush();
    else if (status === "idle" && !micRef.current) init();
  };

  const label = { starting: "Starting the microphone...", listening: "Listening", verifying: "Checking who is speaking...", rejected: "Not recognised as you", thinking: "Thinking...", speaking: "Speaking", idle: "Tap the orb to start" }[status] || "Listening";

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
          <div className={`vo-st ${status}`}>
            {label}
            {lockLabel && <span className="vo-lk"><Lock size={11} /> {lockLabel} lock</span>}
            {faceOn && <span className={`vo-fc ${faceSt}`}><video ref={prevRef} muted playsInline autoPlay />{FACE_LABEL[faceSt]}</span>}
          </div>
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
