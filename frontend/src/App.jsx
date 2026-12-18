import { useState } from "react";
import { Sparkles, Search, Radar, Crown, Rocket, Radio, BookOpen, Gem } from "lucide-react";
import Scanner from "./components/Scanner.jsx";
import Picks from "./components/Picks.jsx";
import Buy from "./components/Buy.jsx";
import Live from "./components/Live.jsx";
import Guide from "./components/Guide.jsx";
import Metals from "./components/Metals.jsx";
import Deepdive from "./components/Deepdive.jsx";

const TABS = [
  ["buy", Rocket, "Buy Stocks", "Buy"],
  ["live", Radio, "Live Updates", "Live"],
  ["metals", Gem, "Gold & Silver", "Gold"],
  ["guide", BookOpen, "Order Guide", "Guide"],
  ["picks", Crown, "Quick Picks", "Picks"],
  ["scan", Radar, "Scanner", "Scan"],
];

export default function App() {
  const [market, setMarket] = useState("IN");
  const [tab, setTab] = useState("buy");
  const [symbol, setSymbol] = useState(null);
  const [q, setQ] = useState("");

  const submit = (e) => {
    e.preventDefault();
    const s = q.trim().toUpperCase();
    if (s) {
      setSymbol(s);
      setQ("");
    }
  };
  const go = (t) => { setTab(t); setSymbol(null); window.scrollTo({ top: 0, behavior: "smooth" }); };

  return (
    <>
      <div className="aurora">
        <i /><i /><i />
      </div>
      <div className="grid-bg" />
      <div className="shell">
        <header className="nav">
          <button className="brand" onClick={() => setSymbol(null)}>
            <span className="logo"><Sparkles size={18} /></span>
            Stock<b>Oracle</b> <em>AI</em>
          </button>
          <form className="search" onSubmit={submit}>
            <Search size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search symbol: TCS.NS, AAPL, ^NSEI..." enterKeyHint="search" autoCapitalize="characters" />
          </form>
          <nav className="seg tabs" aria-label="Sections">
            {TABS.map(([k, Icon, full, short]) => (
              <button key={k} className={tab === k ? "on" : ""} onClick={() => go(k)}>
                <Icon size={14} /><span className="lbl-full">{full}</span><span className="lbl-short">{short}</span>
              </button>
            ))}
          </nav>
          <div className="seg market">
            {[["IN", "🇮🇳 India"], ["US", "🇺🇸 US"]].map(([k, label]) => (
              <button key={k} className={market === k ? "on" : ""} onClick={() => { setMarket(k); setSymbol(null); }}>
                {label}
              </button>
            ))}
          </div>
        </header>

        {symbol ? (
          <Deepdive symbol={symbol} onBack={() => setSymbol(null)} />
        ) : tab === "buy" ? (
          <Buy market={market} onPick={setSymbol} />
        ) : tab === "live" ? (
          <Live market={market} onPick={setSymbol} />
        ) : tab === "metals" ? (
          <Metals market={market} />
        ) : tab === "guide" ? (
          <Guide market={market} />
        ) : tab === "picks" ? (
          <Picks market={market} onPick={setSymbol} />
        ) : (
          <Scanner market={market} onPick={setSymbol} />
        )}

        <footer>
          <div className="credit">
            <span className="credit-logo"><Sparkles size={14} /></span>
            <span>Created by <a href="https://github.com/jaydheep" target="_blank" rel="noreferrer">Jaydheep R</a></span>
            <span className="credit-dot">·</span>
            <span>© 2026</span>
          </div>
          <p>Educational project powered by Gemini. Predictions are model opinions, not financial advice. Markets are unpredictable; invest responsibly.</p>
        </footer>
      </div>
    </>
  );
}
