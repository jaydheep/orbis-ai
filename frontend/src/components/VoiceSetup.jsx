import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Camera, Check, Fingerprint, Mic as MicIcon, Play, ShieldCheck, Trash2, Volume2, X } from "lucide-react";
import { LANGS, getLang } from "../i18n.js";
import { BCP, Mic, loadPrefs, savePrefs } from "../voiceEngine.js";
import { clearVoiceprint, enroll, features, loadVoiceprint, saveVoiceprint, verify } from "../voiceprint.js";
import { clearFaceprint, describeFrame, loadFace, loadFaceprint, matchFace, openCamera, saveFaceprint } from "../faceid.js";
import "../face.css";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PROMPTS = [
  "Hey Orbi, what is the best stock to buy today?",
  "Tell me the gold rate and how the market is doing right now.",
  "Open the crypto screen and show me Bitcoin.",
  "Which sector is leading, and what are the risks?",
  "I want to invest for fast growth, but keep my risk under control.",
];
const FACE_PROMPTS = ["Look straight at the camera", "Turn your head slightly to the left", "Turn slightly to the right", "Tilt your chin up a little", "Smile and look straight"];
const MODES = [
  ["off", "Anyone", "No check. Orbi answers whoever speaks."],
  ["voice", "My voice", "Only a voice that matches yours."],
  ["face", "My face", "Only while the camera sees you."],
  ["either", "Face or voice", "Either is enough. If your face is hidden, your voice still works."],
];

export default function VoiceSetup() {
  const [p, setP] = useState(loadPrefs());
  const [vp, setVp] = useState(loadVoiceprint());
  const [fp, setFp] = useState(loadFaceprint());
  const [mode, setMode] = useState(null); // voice wizard: null | enroll | test
  const [step, setStep] = useState(0);
  const [rec, setRec] = useState(false);
  const [level, setLevel] = useState(0);
  const [msg, setMsg] = useState("");
  const [res, setRes] = useState(null);
  const [fmode, setFmode] = useState(null); // face wizard: null | enroll | test
  const [fstep, setFstep] = useState(0);
  const [fmsg, setFmsg] = useState("");
  const [fres, setFres] = useState(null);
  const [note, setNote] = useState("");
  const [voices, setVoices] = useState([]);
  const micRef = useRef(null);
  const camRef = useRef(null);
  const pvRef = useRef(null);
  const faceRun = useRef(0);
  const listRef = useRef([]);
  const stepRef = useRef(0);
  const modeRef = useRef(null);
  const lang = getLang();
  const upd = (patch) => setP((cur) => { const n = { ...cur, ...patch }; savePrefs(n); return n; });

  useEffect(() => {
    const load = () => setVoices(window.speechSynthesis?.getVoices?.() || []);
    load();
    window.speechSynthesis?.addEventListener?.("voiceschanged", load);
    return () => { window.speechSynthesis?.removeEventListener?.("voiceschanged", load); stopMic(); stopFace(); };
  }, []);

  // ----- voice registration -----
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
      upd({ verify: loadFaceprint() ? "either" : "voice" });
      setNote("Your voice is registered.");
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
  const begin = (m) => { stopMic(); listRef.current = []; stepRef.current = 0; setStep(0); setRes(null); setMsg(""); setNote(""); modeRef.current = m; setMode(m); };
  const cancel = () => { stopMic(); modeRef.current = null; setMode(null); setMsg(""); };

  // ----- face registration -----
  const stopFace = () => { faceRun.current++; try { camRef.current?.stop(); } catch { /* ignore */ } camRef.current = null; };
  const closeFace = () => { stopFace(); setFmode(null); setFmsg(""); };
  const startFace = async (m) => {
    stopFace();
    const id = faceRun.current;
    setFmode(m); setFres(null); setFstep(0); setNote("");
    setFmsg("Loading the face model (about 7 MB, only the first time)...");
    try {
      const f = await loadFace();
      if (id !== faceRun.current) return;
      const cam = await openCamera();
      if (id !== faceRun.current) { cam.stop(); return; }
      camRef.current = cam;
      if (pvRef.current) { pvRef.current.srcObject = cam.stream; pvRef.current.play?.().catch(() => {}); }
      if (m === "enroll") {
        const caps = [];
        let last = 0;
        setFmsg(FACE_PROMPTS[0]);
        while (id === faceRun.current) {
          const r = await describeFrame(f, cam.video);
          if (id !== faceRun.current) return;
          if (r && r.score > 0.75) {
            if (Date.now() - last > 1200) {
              caps.push(r.desc); last = Date.now(); setFstep(caps.length);
              if (caps.length >= FACE_PROMPTS.length) {
                saveFaceprint(caps); setFp(loadFaceprint());
                upd({ verify: loadVoiceprint() ? "either" : "face" });
                closeFace(); setNote("Your face is registered.");
                return;
              }
              setFmsg(FACE_PROMPTS[caps.length]);
            }
          } else setFmsg("I cannot see your face clearly. Move into the light and look at the camera.");
          await sleep(300);
        }
      } else {
        const end = Date.now() + 6000;
        let best = null;
        setFmsg("Look at the camera...");
        while (id === faceRun.current && Date.now() < end) {
          const r = await describeFrame(f, cam.video);
          if (id !== faceRun.current) return;
          if (r) { const mt = matchFace(r.desc, p.sens); if (!best || mt.dist < best.dist) best = mt; setFres(best); setFmsg(""); } else setFmsg("I cannot see a face.");
          await sleep(400);
        }
        stopFace();
        setFres(best); setFmsg(best ? "" : "I did not see a face during the test.");
      }
    } catch {
      if (id === faceRun.current) { stopFace(); setFmsg("I cannot use the camera or load the face model. Allow camera access and check your internet connection."); }
    }
  };

  const prefix = (BCP[lang] || "en-IN").slice(0, 2);
  const list = voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
  const testVoice = () => {
    const s = window.speechSynthesis;
    if (!s) return;
    s.cancel();
    const u = new SpeechSynthesisUtterance("Hi, I am Orbi. This is how I sound.");
    u.lang = BCP[lang] || "en-IN"; u.rate = p.rate;
    const v = voices.find((x) => x.name === p.voiceName);
    if (v) u.voice = v;
    s.speak(u);
  };
  const need = (m) => (m === "voice" ? !vp : m === "face" ? !fp : m === "either" ? !vp && !fp : false);
  const missing = need(p.verify);

  return (
    <div className="card vs">
      <h3><Fingerprint size={16} /> Voice assistant: who can talk to Orbi</h3>
      <p className="muted vs-note">Tap the round mic button on any screen to talk to Orbi. Choose who it should answer, then register your voice, your face, or both.</p>

      <div className="vw-modes">
        {MODES.map(([k, t, d]) => (
          <button key={k} className={p.verify === k ? "on" : ""} disabled={k !== "off" && need(k) && k !== p.verify && !(k === "either" && (vp || fp))} onClick={() => upd({ verify: k })}>
            <b>{t}</b><small>{d}</small>
          </button>
        ))}
      </div>
      {missing && <div className="vs-msg">This choice needs a registered {p.verify === "face" ? "face" : p.verify === "voice" ? "voice" : "face or voice"}. Until you register one, Orbi answers everyone.</div>}
      {note && <div className="vs-msg ok">{note}</div>}

      <div className="vw-bio">
        <div>
          <h4><MicIcon size={15} /> My voice</h4>
          {vp ? <span className="vs-ok"><Check size={15} /> Registered ({vp.n} samples)</span> : <span className="vs-no"><AlertTriangle size={15} /> Not registered</span>}
          <div className="vs-btns">
            <button className="ghost" onClick={() => begin("enroll")}><MicIcon size={14} /> {vp ? "Register again" : "Register"}</button>
            {vp && <button className="ghost" onClick={() => begin("test")}><Play size={14} /> Test</button>}
            {vp && <button className="ghost" onClick={() => { clearVoiceprint(); setVp(null); setMsg(""); }}><Trash2 size={14} /> Delete</button>}
          </div>
        </div>
        <div>
          <h4><Camera size={15} /> My face</h4>
          {fp ? <span className="vs-ok"><Check size={15} /> Registered ({fp.n} samples)</span> : <span className="vs-no"><AlertTriangle size={15} /> Not registered</span>}
          <div className="vs-btns">
            <button className="ghost" onClick={() => startFace("enroll")}><Camera size={14} /> {fp ? "Register again" : "Register"}</button>
            {fp && <button className="ghost" onClick={() => startFace("test")}><Play size={14} /> Test</button>}
            {fp && <button className="ghost" onClick={() => { clearFaceprint(); setFp(null); }}><Trash2 size={14} /> Delete</button>}
          </div>
        </div>
      </div>

      {mode && (
        <div className="vs-wiz">
          {mode === "enroll" ? (<>
            <div className="vs-step">Voice sample {step + 1} of {PROMPTS.length}</div>
            <p className="vs-prompt">Read this out loud, naturally:</p>
            <blockquote className="notranslate" translate="no">{PROMPTS[step]}</blockquote>
            <small className="muted">Use your normal voice, in a quiet place, holding the phone the way you normally do. Any language is fine.</small>
          </>) : (<>
            <div className="vs-step">Voice test</div>
            <p className="vs-prompt">Say anything for a few seconds, for example "Hey Orbi, what is the gold rate?"</p>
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

      {fmode && (
        <div className="vs-wiz vf-wrap">
          <div className="vs-step">{fmode === "enroll" ? `Face sample ${Math.min(fstep + 1, FACE_PROMPTS.length)} of ${FACE_PROMPTS.length}` : "Face test"}</div>
          <video ref={pvRef} className="vf-prev" autoPlay muted playsInline />
          {fmode === "enroll" && <div className="vf-dots">{FACE_PROMPTS.map((_, i) => <i key={i} className={i < fstep ? "on" : ""} />)}</div>}
          {fmsg && <div className="vs-msg">{fmsg}</div>}
          {fres && fmode === "test" && (<div className={`vs-res ${fres.ok ? "ok" : "no"}`} style={{ width: "100%" }}><b>{fres.ok ? "That is you" : "Not recognised as you"}</b><span>Match score {fres.conf}%</span></div>)}
          <small className="muted">The picture stays on this device. Only 128 numbers per sample are saved, never a photo.</small>
          <button className="ghost" onClick={closeFace}><X size={14} /> Close</button>
        </div>
      )}

      <div className="se-row">
        <span><ShieldCheck size={14} style={{ verticalAlign: -2 }} /> Match strictness (face and voice)</span>
        <div className="seg">{[["strict", "Strict"], ["normal", "Normal"], ["relaxed", "Relaxed"]].map(([k, l]) => <button key={k} className={p.sens === k ? "on" : ""} onClick={() => upd({ sens: k })}>{l}</button>)}</div>
      </div>
      <small className="muted">If Orbi ignores you too often, choose Relaxed. If other people get through, choose Strict. With Face or voice, every time your face is confirmed but your voice does not match, that recording is quietly added to your voice samples, so the voice check improves by itself. Register your voice again if it is still wrong.</small>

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
        <span>Show captions on the assistant</span>
        <label className="vs-sw"><input type="checkbox" checked={p.captions} onChange={(e) => upd({ captions: e.target.checked })} /><i /></label>
      </div>
      <small className="muted">Face and voice matching run on your device and only numbers are stored, never a photo or a recording. These are convenience filters, not security locks: a photo of you could fool the face check, and noise or a similar voice can fool the voice check.</small>
    </div>
  );
}
