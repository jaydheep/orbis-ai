// Microphone capture with voice-activity detection, plus helpers shared by the assistant and the voice setup screen.
const PK = "so:voice2";
// verify: who may talk to the assistant: off (anyone), voice, face, or either (face OR voice is enough)
export const defaultPrefs = { verify: "off", sens: "normal", rate: 1, silence: 1000, captions: true, muted: false, voiceName: "" };
export const loadPrefs = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(PK) || "{}") || {};
    const p = { ...defaultPrefs, ...raw };
    if (raw.verify === undefined) p.verify = raw.lock ? "voice" : "off"; // older versions only had a voice lock
    delete p.lock;
    return p;
  } catch { return { ...defaultPrefs }; }
};
export const savePrefs = (p) => { try { localStorage.setItem(PK, JSON.stringify(p)); } catch { /* ignore */ } };

export const BCP = { en: "en-IN", tanglish: "en-IN", ta: "ta-IN", hi: "hi-IN", te: "te-IN", ml: "ml-IN", kn: "kn-IN", bn: "bn-IN", mr: "mr-IN", gu: "gu-IN", pa: "pa-IN", ur: "ur-PK", ar: "ar-SA", fr: "fr-FR", es: "es-ES", de: "de-DE", "zh-CN": "zh-CN", "zh-TW": "zh-TW", ja: "ja-JP", ko: "ko-KR", ru: "ru-RU", pt: "pt-BR", id: "id-ID", it: "it-IT", tr: "tr-TR", nl: "nl-NL", th: "th-TH", vi: "vi-VN", pl: "pl-PL", uk: "uk-UA", he: "he-IL", fa: "fa-IR", sv: "sv-SE", el: "el-GR", ne: "ne-NP", si: "si-LK" };

// The reply may be in a different script than the app language, so choose the speaking voice from the text itself.
export function ttsLangFor(text, appLang) {
  const t = text || "";
  if (/[\u0B80-\u0BFF]/.test(t)) return "ta-IN";
  if (/[\u0900-\u097F]/.test(t)) return "hi-IN";
  if (/[\u0C00-\u0C7F]/.test(t)) return "te-IN";
  if (/[\u0D00-\u0D7F]/.test(t)) return "ml-IN";
  if (/[\u0C80-\u0CFF]/.test(t)) return "kn-IN";
  if (/[\u0980-\u09FF]/.test(t)) return "bn-IN";
  if (/[\u0A80-\u0AFF]/.test(t)) return "gu-IN";
  if (/[\u0A00-\u0A7F]/.test(t)) return "pa-IN";
  if (/[\uAC00-\uD7AF]/.test(t)) return "ko-KR";
  if (/[\u3040-\u30FF]/.test(t)) return "ja-JP";
  if (/[\u4E00-\u9FFF]/.test(t)) return "zh-CN";
  if (/[\u0600-\u06FF]/.test(t)) return appLang === "ur" ? "ur-PK" : "ar-SA";
  if (/[\u0400-\u04FF]/.test(t)) return appLang === "uk" ? "uk-UA" : "ru-RU";
  if (/[\u0370-\u03FF]/.test(t)) return "el-GR";
  if (/[\u0590-\u05FF]/.test(t)) return "he-IL";
  if (/[\u0E00-\u0E7F]/.test(t)) return "th-TH";
  return BCP[appLang] || "en-IN";
}

export function resampleTo16k(buf, sr) {
  if (sr === 16000) return buf;
  const ratio = sr / 16000;
  const n = Math.floor(buf.length / ratio);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * ratio), b = Math.min(buf.length, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let j = a; j < b; j++) s += buf[j];
    out[i] = s / Math.max(1, b - a);
  }
  return out;
}

export function encodeWav(f32, sr = 16000) {
  let peak = 0;
  for (let i = 0; i < f32.length; i++) peak = Math.max(peak, Math.abs(f32[i]));
  const g = peak > 0.01 ? 0.92 / peak : 1;
  const buf = new ArrayBuffer(44 + f32.length * 2);
  const v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + f32.length * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, f32.length * 2, true);
  for (let i = 0; i < f32.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, f32[i] * g)) * 0x7fff, true);
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const concat = (parts) => {
  const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  parts.forEach((p) => { out.set(p, o); o += p.length; });
  return out;
};

// Listens continuously, cuts the stream into spoken phrases (onSegment gets 16 kHz mono samples).
export class Mic {
  constructor(o) { this.o = { silenceMs: 1000, maxMs: 14000, ...o }; this.paused = false; this.floor = 0.004; this.reset(); }
  reset() { this.speaking = false; this.seg = []; this.pre = []; this.hot = 0; this.lastVoice = 0; this.t0 = 0; this.voiceMs = 0; }
  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const AC = window.AudioContext || window.webkitAudioContext;
    try { this.ctx = new AC({ sampleRate: 16000 }); } catch { this.ctx = new AC(); }
    await this.ctx.resume();
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.proc = this.ctx.createScriptProcessor(2048, 1, 1);
    this.sink = this.ctx.createGain();
    this.sink.gain.value = 0;
    this.src.connect(this.proc); this.proc.connect(this.sink); this.sink.connect(this.ctx.destination);
    this.proc.onaudioprocess = (e) => this.process(e.inputBuffer.getChannelData(0));
  }
  process(raw) {
    const x = resampleTo16k(new Float32Array(raw), this.ctx.sampleRate);
    let s = 0;
    for (let i = 0; i < x.length; i++) s += x[i] * x[i];
    const rms = Math.sqrt(s / x.length);
    this.o.onLevel?.(rms, this.speaking);
    if (this.paused) { this.reset(); return; }
    const now = performance.now();
    const ms = x.length / 16;
    if (!this.speaking) {
      this.floor = this.floor * 0.96 + Math.min(rms, 0.05) * 0.04;
      this.pre.push(x);
      while (this.pre.length > 4) this.pre.shift();
      this.hot = rms > Math.max(0.012, this.floor * 3.5) ? this.hot + 1 : 0;
      if (this.hot >= 2) { this.speaking = true; this.seg = [...this.pre]; this.pre = []; this.lastVoice = now; this.t0 = now; this.voiceMs = 0; this.o.onSpeechStart?.(); }
    } else {
      this.seg.push(x);
      if (rms > Math.max(0.01, this.floor * 2.6)) { this.lastVoice = now; this.voiceMs += ms; }
      if (now - this.lastVoice > this.o.silenceMs || now - this.t0 > this.o.maxMs) this.finish();
    }
  }
  finish() {
    const total = concat(this.seg);
    const ok = this.voiceMs >= 500;
    this.reset();
    if (ok) this.o.onSegment?.(total); else this.o.onShort?.();
  }
  flush() { if (this.speaking) this.finish(); }
  pause() { this.paused = true; this.reset(); }
  resume() { this.paused = false; this.reset(); }
  stop() {
    try { this.proc.onaudioprocess = null; this.src.disconnect(); this.proc.disconnect(); this.sink.disconnect(); } catch { /* ignore */ }
    try { this.stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
    try { this.ctx?.close(); } catch { /* ignore */ }
  }
}
