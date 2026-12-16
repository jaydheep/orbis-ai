const BASE = import.meta.env.VITE_API_URL || "";

async function get(path) {
  const r = await fetch(BASE + path);
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error(body.detail || r.statusText);
  }
  return r.json();
}

export const api = {
  scan: (market) => get(`/api/scan?market=${market}`),
  buy: (market) => get(`/api/buy?market=${market}`),
  live: (market) => get(`/api/live?market=${market}`),
  analyze: (symbol) => get(`/api/analyze/${encodeURIComponent(symbol)}`),
  daily: (symbol, days) => get(`/api/daily/${encodeURIComponent(symbol)}?days=${days}`),
};
