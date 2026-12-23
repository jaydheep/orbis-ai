// Face check for the voice assistant. Everything runs in the browser: the camera picture never leaves the device and only 128 numbers
// per sample are stored. The face-api library and its small models are downloaded once, on demand, from the jsDelivr CDN.
const CDN = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15";
const KEY = "so:fp";
const THR = { strict: 0.45, normal: 0.52, relaxed: 0.6 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let lib = null;
let loading = null;
export function loadFace() {
  if (lib) return Promise.resolve(lib);
  if (!loading) {
    loading = (async () => {
      const f = await import(/* @vite-ignore */ `${CDN}/dist/face-api.esm.js`);
      try { await f.tf.setBackend("webgl"); } catch { /* the default backend is fine */ }
      await f.tf.ready();
      await Promise.all([
        f.nets.tinyFaceDetector.loadFromUri(`${CDN}/model`),
        f.nets.faceLandmark68TinyNet.loadFromUri(`${CDN}/model`),
        f.nets.faceRecognitionNet.loadFromUri(`${CDN}/model`),
      ]);
      lib = f;
      return f;
    })().catch((e) => { loading = null; throw e; });
  }
  return loading;
}

export async function describeFrame(f, video) {
  if (!video || video.readyState < 2) return null;
  const r = await f.detectSingleFace(video, new f.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 })).withFaceLandmarks(true).withFaceDescriptor();
  return r ? { desc: Array.from(r.descriptor), score: r.detection.score } : null;
}

export async function openCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 480 }, height: { ideal: 360 } }, audio: false });
  const video = document.createElement("video");
  video.muted = true; video.playsInline = true; video.srcObject = stream;
  video.style.cssText = "position:fixed;left:-9999px;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
  document.body.appendChild(video);
  await video.play();
  return { stream, video, stop() { stream.getTracks().forEach((t) => t.stop()); video.remove(); } };
}

const dist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) { const x = a[i] - b[i]; s += x * x; } return Math.sqrt(s); };
export const loadFaceprint = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const hasFaceprint = () => !!loadFaceprint();
export const saveFaceprint = (d) => { try { localStorage.setItem(KEY, JSON.stringify({ v: 1, n: d.length, created: Date.now(), d })); } catch { /* ignore */ } };
export const clearFaceprint = () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } };

// Distance between faces: below about 0.5 is normally the same person. Uses the average of the two closest saved samples.
export function matchFace(desc, sens = "normal") {
  const t = loadFaceprint();
  if (!t) return { ok: false, dist: 9, conf: 0 };
  const ds = t.d.map((x) => dist(desc, x)).sort((a, b) => a - b);
  const best = (ds[0] + (ds[1] ?? ds[0])) / 2;
  return { ok: best <= (THR[sens] ?? 0.52), dist: best, conf: Math.round(100 * Math.max(0, Math.min(1, (0.8 - best) / 0.4))) };
}

// Keeps looking through the front camera and remembers when the registered face was last seen.
export class FaceWatcher {
  constructor({ sens = "normal", onState } = {}) {
    this.sens = sens; this.onState = onState; this.running = false; this.lastOwner = 0; this.busy = null;
    this.state = { present: false, owner: false };
  }
  async start() {
    this.f = await loadFace();
    this.cam = await openCamera();
    this.running = true;
    this.loop();
    return this.cam.stream;
  }
  once() {
    if (this.busy) return this.busy;
    this.busy = (async () => {
      try {
        const r = await describeFrame(this.f, this.cam.video);
        if (!r) this.state = { present: false, owner: false };
        else {
          const m = matchFace(r.desc, this.sens);
          this.state = { present: true, owner: m.ok, dist: m.dist, conf: m.conf };
          if (m.ok) this.lastOwner = Date.now();
        }
        this.onState?.(this.state);
      } finally { this.busy = null; }
      return this.state;
    })();
    return this.busy;
  }
  async loop() {
    while (this.running) {
      try { await this.once(); } catch { /* try again next time */ }
      await sleep(1400);
    }
  }
  async isOwner() {
    if (Date.now() - this.lastOwner < 5000) return true;
    try { return (await this.once()).owner; } catch { return false; }
  }
  stop() { this.running = false; try { this.cam?.stop(); } catch { /* ignore */ } }
}
