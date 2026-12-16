import { useState } from "react";
import { Sparkles, Search, Radar, Crown, Rocket, Radio } from "lucide-react";
import Scanner from "./components/Scanner.jsx";
import Picks from "./components/Picks.jsx";
import Buy from "./components/Buy.jsx";
import Live from "./components/Live.jsx";
import Deepdive from "./components/Deepdive.jsx";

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
  const go = (t) => { setTab(t); setSymbol(null); };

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
            <button className={tab === "buy" ? "on" : ""} onClick={() => go("buy")}><Rocket size={14} /> Buy Stocks</button>
            <button className={tab === "live" ? "on" : ""} onClick={() => go("live")}><Radio size={14} /> Live Updates</button>
            <button className={tab === "picks" ? "on" : ""} onClick={() => go("picks")}><Crown size={14} /> Quick Picks</button>
            <button className={tab === "scan" ? "on" : ""} onClick={() => go("scan")}><Radar size={14} /> Scanner</button>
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
        ) : tab === "buy" ? (
          <Buy market={market} onPick={setSymbol} />
        ) : tab === "live" ? (
          <Live market={market} onPick={setSymbol} />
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
