// Names that must never be translated or turned into Tanglish (for example "Gemini" must not become "jemini").
// They are swapped for placeholders like X1X before translation and put back afterwards.
const NAMES = [
  "Gemini", "Google News", "Google Search", "Google", "Yahoo Finance", "Yahoo", "Orbis", "Orbi", "OpenAI", "Anthropic", "ChatGPT", "Claude", "Vercel",
  "Nasdaq", "Nifty 50", "Nifty Bank", "Nifty IT", "Nifty Pharma", "Nifty Auto", "Nifty FMCG", "Nifty Metal", "Nifty Energy", "Nifty Realty", "Nifty", "Sensex",
  "S&P 500", "Dow Jones", "FTSE 100", "DAX", "CAC 40", "Nikkei 225", "Nikkei", "Hang Seng", "ASX 200", "Shanghai",
  "Bitcoin", "Ethereum", "Solana", "Dogecoin", "Cardano", "Tether", "Ripple", "Binance",
  "NVIDIA", "Microsoft", "Alphabet", "Amazon", "Meta", "Tesla", "Apple", "Netflix", "Palantir", "Broadcom", "TSMC", "Costco", "Disney", "Uber", "JPMorgan Chase", "JPMorgan", "Visa", "Intel",
  "Reliance Industries", "Reliance", "Tata Consultancy Services", "Tata Consultancy", "Infosys", "HDFC Bank", "ICICI Bank", "State Bank of India", "Bharti Airtel", "Airtel",
  "Larsen & Toubro", "Mahindra & Mahindra", "Sun Pharma", "Maruti Suzuki", "Maruti", "Wipro", "Tata Steel", "Tata Motors", "Bajaj Finance", "Hindustan Unilever", "Adani Enterprises", "Adani",
  "Eternal", "Zomato", "Titan", "Tanishq", "Anglo American", "De Beers", "Signet Jewelers", "Gold BeES", "Silver BeES", "COMEX", "MCX", "Brent", "WTI", "Federal Reserve",
  "Delivery", "Intraday", "stop-loss", "Stop-loss", "Stop Loss", "stop loss",
];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const RE = new RegExp(
  "\\^?[A-Z][A-Z0-9]{1,9}(?:[.\\-=][A-Z0-9]{1,6})+|\\b(?:" + [...NAMES].sort((a, b) => b.length - a.length).map(esc).join("|") + ")\\b|\\b[A-Z]{2,6}\\b",
  "g",
);

export function protect(text) {
  const terms = [];
  const p = text.replace(RE, (m) => { terms.push(m); return `X${terms.length}X`; });
  return { p, terms };
}

// Returns null when a placeholder got lost in translation, so the caller keeps the English original instead of showing a wrong name.
export function restore(tr, terms) {
  for (let i = 0; i < terms.length; i++) if (!new RegExp(`x${i + 1}x`, "i").test(tr)) return null;
  return tr.replace(/x(\d+)x/gi, (m, i) => terms[+i - 1] ?? m);
}

// Paragraphs, descriptions and news: six or more words of real sentence text. Short labels, buttons and headings are not prose.
export function isProse(t) {
  const s = t.trim();
  return s.split(/\s+/).length >= 6 && /[a-z]{3}/.test(s);
}
