const BASE = import.meta.env.VITE_API_URL || "";

// An anonymous random id (no personal data) so the owner's analytics can count unique visitors.
function cid() {
  try {
    let v = localStorage.getItem("so:cid");
    if (!v) { v = (crypto.randomUUID && crypto.randomUUID()) || Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem("so:cid", v); }
    return v;
  } catch { return ""; }
}

async function get(path) {
  const r = await fetch(BASE + path, { headers: { "X-Client-Id": cid() } });
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error(body.detail || r.statusText);
  }
  return r.json();
}

// Tiny browser cache so switching tabs or reopening the site never repeats work that is still fresh.
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };

export const api = {
  // Owner's announcement banner and feature switches.
  config: () => get("/api/config"),
  // Live prices for the red/green colours (refreshed every minute by the screens that show them).
  quote: (symbols) => get(`/api/quote?symbols=${encodeURIComponent(symbols)}`),
  // Scanner data is reused for 20 minutes.
  scan: async (market) => {
    const key = `so:scan:${market}`;
    const c = read(key);
    if (c && Date.now() - c.t < 20 * 60 * 1000) return c.data;
    const data = await get(`/api/scan?market=${market}`);
    write(key, { t: Date.now(), data });
    return data;
  },
  // Buy research is reused until the server says the next checkpoint is due (open+30min, then hourly, then close).
  // force=true re-runs early after breaking news. The key carries a version so a new response shape never mixes with old data.
  buy: async (market, force = false) => {
    const key = `so:buy:v3:${market}`;
    if (!force) {
      const c = read(key);
      if (c && c.valid_until && Date.parse(c.valid_until) > Date.now()) return { ...c, from_browser: true };
    }
    const data = await get(`/api/research?market=${market}${force ? "&force=1" : ""}`);
    if (data.valid_until) write(key, data);
    return data;
  },
  // The opportunity radar is heavy (50+ assets), so the browser keeps it for 10 minutes.
  radar: async () => {
    const c = read("so:radar:v1");
    if (c && Date.now() - c.t < 10 * 60 * 1000) return c.data;
    const data = await get("/api/radar");
    write("so:radar:v1", { t: Date.now(), data });
    return data;
  },
  pulse: (market) => get(`/api/pulse?market=${market}`),
  hub: (topic) => get(`/api/hub/${topic}`),
  metals: () => get("/api/metals"),
  metal: (key, range) => get(`/api/metals/${key}?range=${range}`),
  live: (market) => get(`/api/live?market=${market}`),
  analyze: (symbol) => get(`/api/analyze/${encodeURIComponent(symbol)}`),
  daily: (symbol, days) => get(`/api/daily/${encodeURIComponent(symbol)}?days=${days}`),
};
