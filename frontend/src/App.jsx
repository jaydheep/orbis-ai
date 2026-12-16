import { useState } from "react";
import { Sparkles, Search, Radar, Crown } from "lucide-react";
import Scanner from "./components/Scanner.jsx";
import Picks from "./components/Picks.jsx";
import Deepdive from "./components/Deepdive.jsx";

export default function App() {
  const [market, setMarket] = useState("IN");
  const [tab, setTab] = useState("picks");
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
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search symbol: TCS.NS, AAPL, ^NSEI..." />
          </form>
          <div className="seg">
            <button className={tab === "picks" ? "on" : ""} onClick={() => { setTab("picks"); setSymbol(null); }}><Crown size={14} /> Buy Picks</button>
            <button className={tab === "scan" ? "on" : ""} onClick={() => { setTab("scan"); setSymbol(null); }}><Radar size={14} /> Scanner</button>
          </div>
          <div className="seg">
            {[["IN", "🇮🇳 India"], ["US", "🇺🇸 US"]].map(([k, label]) => (
              <button key={k} className={market === k ? "on" : ""} onClick={() => { setMarket(k); setSymbol(null); }}>
                {label}
              </button>
            ))}
          </div>
        </header>

        {symbol ? (
          <Deepdive symbol={symbol} onBack={() => setSymbol(null)} />
        ) : tab === "picks" ? (
          <Picks market={market} onPick={setSymbol} />
        ) : (
          <Scanner market={market} onPick={setSymbol} />
        )}

        <footer>
          Educational project powered by Gemini. Predictions are model opinions, not financial advice. Markets are unpredictable; invest responsibly.
        </footer>
      </div>
    </>
  );
}
