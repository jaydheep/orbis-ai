const BASE = import.meta.env.VITE_API_URL || "";

async function get(path) {
  const r = await fetch(BASE + path);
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
  // The key carries a version (v2) so a new response shape is never mixed with old saved data.
  buy: async (market) => {
    const key = `so:buy:v2:${market}`;
    const c = read(key);
    if (c && c.valid_until && Date.parse(c.valid_until) > Date.now()) return { ...c, from_browser: true };
    const data = await get(`/api/buy?market=${market}`);
    if (data.valid_until) write(key, data);
    return data;
  },
  live: (market) => get(`/api/live?market=${market}`),
  analyze: (symbol) => get(`/api/analyze/${encodeURIComponent(symbol)}`),
  daily: (symbol, days) => get(`/api/daily/${encodeURIComponent(symbol)}?days=${days}`),
};
