// Lightweight voice matching ("voice lock"). It compares the sound of a voice (MFCC timbre statistics and pitch) with the
// samples you recorded. Everything runs on the device; only numbers are stored, never audio. It is a convenience filter,
// not a security system: noise, a different microphone or a very similar voice can fool it.
const SR = 16000, FL = 400, HOP = 160, NFFT = 512, NMEL = 26, NC = 13;
const KEY = "so:vp";

const win = Float64Array.from({ length: FL }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FL - 1)));
const hz2mel = (f) => 2595 * Math.log10(1 + f / 700);
const mel2hz = (m) => 700 * (10 ** (m / 2595) - 1);
const bank = (() => {
  const lo = hz2mel(80), hi = hz2mel(7600);
  const pts = Array.from({ length: NMEL + 2 }, (_, i) => mel2hz(lo + ((hi - lo) * i) / (NMEL + 1)));
  const bins = pts.map((f) => Math.floor(((NFFT + 1) * f) / SR));
  const out = [];
  for (let m = 1; m <= NMEL; m++) {
    const f = new Float64Array(NFFT / 2 + 1);
    for (let k = bins[m - 1]; k < bins[m]; k++) f[k] = (k - bins[m - 1]) / Math.max(1, bins[m] - bins[m - 1]);
    for (let k = bins[m]; k < bins[m + 1]; k++) f[k] = (bins[m + 1] - k) / Math.max(1, bins[m + 1] - bins[m]);
    out.push(f);
  }
  return out;
})();
const dct = Array.from({ length: NC }, (_, c) => Float64Array.from({ length: NMEL }, (_, m) => Math.cos((Math.PI * (c + 1) * (m + 0.5)) / NMEL)));

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang), h = len / 2;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < h; k++) {
        const a = i + k, b = a + h;
        const vr = re[b] * cr - im[b] * ci, vi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - vr; im[b] = im[a] - vi; re[a] += vr; im[a] += vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

// 29 numbers per recording: MFCC mean (13), MFCC spread (13), pitch mean, pitch spread, share of pitched frames.
export function features(x) {
  const nF = Math.floor((x.length - FL) / HOP) + 1;
  if (nF < 40) return null;
  const y = new Float64Array(x.length);
  y[0] = x[0];
  for (let i = 1; i < x.length; i++) y[i] = x[i] - 0.97 * x[i - 1];
  const en = new Float64Array(nF);
  for (let f = 0; f < nF; f++) { let e = 0; for (let i = 0; i < FL; i++) { const v = y[f * HOP + i]; e += v * v; } en[f] = Math.log(e + 1e-9); }
  const sorted = [...en].sort((a, b) => a - b);
  const thr = Math.max(sorted[Math.floor(nF * 0.4)], sorted[nF - 1] - 7);
  const sum = new Float64Array(NC), sq = new Float64Array(NC);
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
  const lm = new Float64Array(NMEL);
  const pitch = [];
  let used = 0;
  for (let f = 0; f < nF; f++) {
    if (en[f] <= thr) continue;
    re.fill(0); im.fill(0);
    for (let i = 0; i < FL; i++) re[i] = y[f * HOP + i] * win[i];
    fft(re, im);
    for (let m = 0; m < NMEL; m++) { let s = 0; const b = bank[m]; for (let k = 0; k <= NFFT / 2; k++) if (b[k]) s += b[k] * (re[k] * re[k] + im[k] * im[k]); lm[m] = Math.log(s + 1e-10); }
    for (let c = 0; c < NC; c++) { let s = 0; for (let m = 0; m < NMEL; m++) s += dct[c][m] * lm[m]; sum[c] += s; sq[c] += s * s; }
    used++;
    if (used % 2 === 0 && f * HOP + 512 <= x.length) {
      let e0 = 0;
      for (let i = 0; i < 512; i++) e0 += x[f * HOP + i] ** 2;
      let best = 0, lag = 0;
      for (let l = 40; l <= 228; l++) { let s = 0; for (let i = 0; i + l < 512; i++) s += x[f * HOP + i] * x[f * HOP + i + l]; if (s > best) { best = s; lag = l; } }
      if (e0 > 1e-6 && best / e0 > 0.5 && lag) pitch.push(Math.log2(SR / lag));
    }
  }
  if (used < 30) return null;
  const out = new Float64Array(NC * 2 + 3);
  for (let c = 0; c < NC; c++) { const m = sum[c] / used; out[c] = m; out[NC + c] = Math.sqrt(Math.max(1e-9, sq[c] / used - m * m)); }
  if (pitch.length >= 8) {
    const pm = pitch.reduce((a, b) => a + b, 0) / pitch.length;
    out[NC * 2] = pm; out[NC * 2 + 1] = Math.sqrt(pitch.reduce((a, b) => a + (b - pm) ** 2, 0) / pitch.length);
  } else { out[NC * 2] = NaN; out[NC * 2 + 1] = NaN; }
  out[NC * 2 + 2] = pitch.length / Math.max(1, used / 2);
  return out;
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const group = (d) => (d < NC ? 0 : d < NC * 2 ? 1 : 2);
const WEIGHT = [1, 0.6, 1.6];

function dist(x, t) {
  let s = 0, w = 0;
  for (let d = 0; d < t.mu.length; d++) {
    if (!Number.isFinite(x[d])) continue;
    const z = (x[d] - t.mu[d]) / t.sg[d];
    s += t.w[d] * z * z; w += t.w[d];
  }
  return Math.sqrt(s / Math.max(w, 1e-9));
}

export function enroll(list) {
  const n = list.length, D = list[0].length;
  const mu = new Array(D).fill(0), sd = new Array(D).fill(0);
  for (let d = 0; d < D; d++) {
    const v = list.map((f) => f[d]).filter(Number.isFinite);
    if (!v.length) continue;
    mu[d] = v.reduce((a, b) => a + b, 0) / v.length;
    sd[d] = Math.sqrt(v.reduce((a, b) => a + (b - mu[d]) ** 2, 0) / v.length);
  }
  const floors = [0, 1, 2].map((g) => 0.6 * median(sd.filter((_, d) => group(d) === g)) + 1e-3);
  const sg = sd.map((s, d) => Math.max(s, floors[group(d)]));
  const w = sg.map((_, d) => WEIGHT[group(d)]);
  const t = { v: 2, mu, sg, w, thr: 1.5, n, created: Date.now(), fs: list.map((f) => Array.from(f, (x) => (Number.isFinite(x) ? x : null))) };
  let worst = 0;
  for (let i = 0; i < n; i++) {
    const rest = list.filter((_, j) => j !== i);
    const m2 = mu.map((_, d) => { const v = rest.map((f) => f[d]).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : mu[d]; });
    worst = Math.max(worst, dist(list[i], { ...t, mu: m2 }));
  }
  t.thr = Math.max(1.5, worst * 1.25);
  return t;
}

const MULT = { strict: 0.8, normal: 1, relaxed: 1.35 };
export function verify(samples, sens = "normal") {
  const t = loadVoiceprint();
  if (!t) return { ok: false, reason: "none", conf: 0 };
  const f = features(samples);
  if (!f) return { ok: false, reason: "short", conf: 0 };
  const r = dist(f, t) / (t.thr * (MULT[sens] || 1));
  const rn = dist(f, t) / t.thr;
  return { ok: r <= 1, r, conf: Math.round(100 * Math.max(0, Math.min(1, 1.25 - 0.55 * rn))) };
}

// When the face check has confirmed it is you but your voice did not match, that recording is added to your voice sample set,
// so voice matching gets better over time. The first five registered samples are always kept.
export function learn(samples) {
  const t = loadVoiceprint();
  if (!t?.fs) return false;
  const f = features(samples);
  if (!f) return false;
  const list = t.fs.map((a) => Float64Array.from(a, (x) => (x == null ? NaN : x)));
  list.push(f);
  const keep = list.length > 20 ? [...list.slice(0, 5), ...list.slice(-15)] : list;
  const nt = enroll(keep);
  nt.created = t.created;
  saveVoiceprint(nt);
  return true;
}

export const loadVoiceprint = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const saveVoiceprint = (t) => { try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* ignore */ } };
export const clearVoiceprint = () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } };
export const hasVoiceprint = () => !!loadVoiceprint();
