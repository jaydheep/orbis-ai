import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Fingerprint, Mic as MicIcon, Play, ShieldCheck, Trash2, Volume2 } from "lucide-react";
import { LANGS, getLang } from "../i18n.js";
import { BCP, Mic, loadPrefs, savePrefs } from "../voiceEngine.js";
import { clearVoiceprint, enroll, features, loadVoiceprint, saveVoiceprint, verify } from "../voiceprint.js";

const PROMPTS = [
  "Hey Oracle, what is the best stock to buy today?",
  "Tell me the gold rate and how the market is doing right now.",
  "Open the crypto screen and show me Bitcoin.",
  "Which sector is leading, and what are the risks?",
  "I want to invest for fast growth, but keep my risk under control.",
];

export default function VoiceSetup() {
  const [p, setP] = useState(loadPrefs());
  const [vp, setVp] = useState(loadVoiceprint());
  const [mode, setMode] = useState(null); // null | enroll | test
  const [step, setStep] = useState(0);
  const [rec, setRec] = useState(false);
  const [level, setLevel] = useState(0);
  const [msg, setMsg] = useState("");
  const [res, setRes] = useState(null);
  const [voices, setVoices] = useState([]);
  const micRef = useRef(null);
  const listRef = useRef([]);
  const stepRef = useRef(0);
  const modeRef = useRef(null);
  const lang = getLang();
  const upd = (patch) => { const n = { ...p, ...patch }; setP(n); savePrefs(n); };

  useEffect(() => {
    const load = () => setVoices(window.speechSynthesis?.getVoices?.() || []);
    load();
    window.speechSynthesis?.addEventListener?.("voiceschanged", load);
    return () => { window.speechSynthesis?.removeEventListener?.("voiceschanged", load); stopMic(); };
  }, []);

  const stopMic = () => { try { micRef.current?.stop(); } catch { /* ignore */ } micRef.current = null; setRec(false); setLevel(0); };

  const onSegment = (s) => {
    stopMic();
    if (modeRef.current === "test") {
      const v = verify(s, p.sens);
      setRes(v); setMsg(v.reason === "short" ? "I could not hear enough speech. Say a full sentence." : "");
      return;
    }
    const f = s.length >= 16000 * 1.6 ? features(s) : null;
    if (!f) { setMsg("I could not hear enough speech. Read the whole sentence, a little louder."); return; }
    listRef.current.push(f);
    setMsg("");
    if (listRef.current.length >= PROMPTS.length) {
      saveVoiceprint(enroll(listRef.current));
      setVp(loadVoiceprint()); setMode(null); modeRef.current = null;
      upd({ lock: true });
      setMsg("Your voice is registered. Voice lock is now on.");
    } else { stepRef.current = listRef.current.length; setStep(stepRef.current); }
  };

  const record = async () => {
    setMsg(""); setRes(null);
    try {
      const m = new Mic({ silenceMs: 1000, maxMs: 12000, onLevel: (r) => setLevel(Math.min(1, r * 12)), onSegment, onShort: () => setMsg("That was too short. Say the full sentence.") });
      await m.start();
      micRef.current = m; setRec(true);
    } catch { setMsg("I cannot use the microphone. Allow microphone access for this site in your browser settings."); }
  };
  const begin = (m) => { stopMic(); listRef.current = []; stepRef.current = 0; setStep(0); setRes(null); setMsg(""); modeRef.current = m; setMode(m); };
  const cancel = () => { stopMic(); modeRef.current = null; setMode(null); setMsg(""); };

  const prefix = (BCP[lang] || "en-IN").slice(0, 2);
  const list = voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
  const testVoice = () => {
    const s = window.speechSynthesis;
    if (!s) return;
    s.cancel();
    const u = new SpeechSynthesisUtterance("Hi, I am Oracle. This is how I sound.");
    u.lang = BCP[lang] || "en-IN"; u.rate = p.rate;
    const v = voices.find((x) => x.name === p.voiceName);
    if (v) u.voice = v;
    s.speak(u);
  };

  return (
    <div className="card vs">
      <h3><Fingerprint size={16} /> Voice assistant and my voice</h3>
      <p className="muted vs-note">Tap the round mic button on any screen to talk to Oracle. Register your voice so it answers only you and ignores everyone else.</p>

      <div className="vs-status">
        {vp ? <span className="vs-ok"><Check size={15} /> Voice registered ({vp.n} samples)</span> : <span className="vs-no"><AlertTriangle size={15} /> No voice registered yet</span>}
        <div className="vs-btns">
          <button className="ghost" onClick={() => begin("enroll")}><MicIcon size={14} /> {vp ? "Register again" : "Register my voice"}</button>
          {vp && <button className="ghost" onClick={() => begin("test")}><Play size={14} /> Test my voice</button>}
          {vp && <button className="ghost" onClick={() => { clearVoiceprint(); setVp(null); upd({ lock: false }); setMsg(""); }}><Trash2 size={14} /> Delete</button>}
        </div>
      </div>

      {mode && (
        <div className="vs-wiz">
          {mode === "enroll" ? (<>
            <div className="vs-step">Sample {step + 1} of {PROMPTS.length}</div>
            <p className="vs-prompt">Read this out loud, naturally:</p>
            <blockquote className="notranslate" translate="no">{PROMPTS[step]}</blockquote>
            <small className="muted">Use your normal voice, in a quiet place, holding the phone the way you normally do. You can read it in any language you like.</small>
          </>) : (<>
            <div className="vs-step">Voice test</div>
            <p className="vs-prompt">Say anything for a few seconds, for example "Hey Oracle, what is the gold rate?"</p>
          </>)}
          <div className="vs-meter"><i style={{ width: `${level * 100}%` }} /></div>
          {res && !res.reason && (<div className={`vs-res ${res.ok ? "ok" : "no"}`}><b>{res.ok ? "Matches your voice" : "Does not match your voice"}</b><span>Match score {res.conf}%</span></div>)}
          {msg && <div className="vs-msg">{msg}</div>}
          <div className="vs-btns">
            <button className="vs-rec" onClick={rec ? stopMic : record}>{rec ? <>Listening... tap to stop</> : <><MicIcon size={16} /> {mode === "test" ? "Start test" : "Record"}</>}</button>
            <button className="ghost" onClick={cancel}>Close</button>
          </div>
        </div>
      )}
      {!mode && msg && <div className="vs-msg ok">{msg}</div>}

      <div className="se-row">
        <span><ShieldCheck size={14} style={{ verticalAlign: -2 }} /> Only respond to my voice</span>
        <label className="vs-sw"><input type="checkbox" checked={p.lock && !!vp} disabled={!vp} onChange={(e) => upd({ lock: e.target.checked })} /><i /></label>
      </div>
      <div className="se-row">
        <span>Voice match strictness</span>
        <div className="seg">{[["strict", "Strict"], ["normal", "Normal"], ["relaxed", "Relaxed"]].map(([k, l]) => <button key={k} className={p.sens === k ? "on" : ""} onClick={() => upd({ sens: k })}>{l}</button>)}</div>
      </div>
      <small className="muted">If it ignores you too often, choose Relaxed or register again in the place you usually talk. If other people get through, choose Strict.</small>

      <div className="se-row">
        <span>Wait after I stop talking</span>
        <div className="seg">{[[700, "Quick"], [1000, "Normal"], [1500, "Patient"]].map(([k, l]) => <button key={k} className={p.silence === k ? "on" : ""} onClick={() => upd({ silence: k })}>{l}</button>)}</div>
      </div>
      <div className="se-row">
        <span>Speech speed {p.rate.toFixed(1)}x</span>
        <input type="range" min="0.7" max="1.4" step="0.1" value={p.rate} onChange={(e) => upd({ rate: +e.target.value })} className="vs-range" />
      </div>
      <div className="se-row">
        <span>Assistant voice ({LANGS.find((l) => l[0] === lang)?.[1]})</span>
        <div className="vs-voice">
          <select value={p.voiceName} onChange={(e) => upd({ voiceName: e.target.value })}><option value="">Automatic</option>{list.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}</select>
          <button className="ghost" onClick={testVoice}><Volume2 size={14} /> Hear it</button>
        </div>
      </div>
      <div className="se-row">
        <span>Show captions on the assistant screen</span>
        <label className="vs-sw"><input type="checkbox" checked={p.captions} onChange={(e) => upd({ captions: e.target.checked })} /><i /></label>
      </div>
      <small className="muted">Voice matching runs on your device and only numbers about your voice are stored, never a recording. It is a convenience filter, not a security lock: noise, another microphone or a very similar voice can fool it.</small>
    </div>
  );
}
