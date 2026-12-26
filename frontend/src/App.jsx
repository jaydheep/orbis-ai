import { useEffect, useRef, useState } from "react";
import {
  Sparkles, Search, Radar as RadarIcon, Crown, Rocket, Radio, BookOpen, Gem, Cpu, Bitcoin, Landmark, Globe, LayoutGrid, Menu, Compass, Languages, Settings as SettingsIcon, ShieldCheck, X,
} from "lucide-react";
import Scanner from "./components/Scanner.jsx";
import Picks from "./components/Picks.jsx";
import Buy from "./components/Buy.jsx";
import Live from "./components/Live.jsx";
import Guide from "./components/Guide.jsx";
import Metals from "./components/Metals.jsx";
import Hub from "./components/Hub.jsx";
import Radar from "./components/Radar.jsx";
import Admin from "./components/Admin.jsx";
import Settings, { TranslateToast } from "./components/Settings.jsx";
import Voice from "./components/Voice.jsx";
import Deepdive from "./components/Deepdive.jsx";
import LiveStrip from "./components/LiveStrip.jsx";
import { api } from "./api.js";
import { getLang, initTranslator, setLanguage, subscribe } from "./i18n.js";

// id, icon, full label, short label (phone dock), description (More menu)
const TABS = [
  ["buy", Rocket, "Buy Stocks", "Buy", "AI picks with reasons and timing"],
  ["radar", Compass, "Invest Now", "Invest", "Fastest opportunities vs risk"],
  ["live", Radio, "Live Updates", "Live", "30 min after open, then hourly"],
  ["metals", Gem, "Gold & Silver", "Gold", "Live metal rates and history"],
  ["ai", Cpu, "Tech & AI", "AI", "Latest AI news and AI stocks"],
  ["crypto", Bitcoin, "Crypto", "Crypto", "Bitcoin, Ethereum and more"],
  ["economy", Landmark, "Economy", "Macro", "Rates, rupee, oil, inflation"],
  ["world", Globe, "World Markets", "World", "Global indices heatmap"],
  ["sectors", LayoutGrid, "Sectors", "Sectors", "Which sectors lead or lag"],
  ["guide", BookOpen, "Order Guide", "Guide", "Delivery, Intraday, MTF explained"],
  ["picks", Crown, "Quick Picks", "Picks", "Fast buy list with allocation"],
  ["scan", RadarIcon, "Scanner", "Scan", "Up, down and trending stocks"],
  ["settings", SettingsIcon, "Settings", "Settings", "Language, voice and preferences"],
  ["admin", ShieldCheck, "Admin", "Admin", "Owner console"],
];
const PRIMARY = ["buy", "radar", "live", "metals"];
const HUBS = ["ai", "crypto", "economy", "world", "sectors"];
const saved = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
// The Admin entry only appears for the owner: open the site once with #admin at the end of the address.
const isAdmin = () => window.location.hash === "#admin" || saved("so:isAdmin", "") === "1";

export default function App() {
  const [market, setMarketState] = useState(() => saved("so:market", "IN"));
  const [tab, setTab] = useState(() => (window.location.hash === "#admin" ? "admin" : "buy"));
  const [symbol, setSymbol] = useState(null);
  const [q, setQ] = useState("");
  const [more, setMore] = useState(false);
  const [lang, setLang] = useState(getLang());
  const [cfg, setCfg] = useState({ announcement: { active: false }, flags: { voice: true, hidden_tabs: [] } });
  const [annOff, setAnnOff] = useState(() => sessionStorage.getItem("so:annOff") || "");

  const savedY = useRef(0); // where the list was scrolled to when a stock was opened
  const symRef = useRef(null);
  const prevTab = useRef("buy");
  symRef.current = symbol;

  const hidden = new Set(cfg.flags?.hidden_tabs || []);
  const admin = isAdmin();
  const tabs = TABS.filter((t) => !hidden.has(t[0]) && (t[0] !== "admin" || admin));

  // Scroll without the page's smooth-scroll animation, after React has painted the new content.
  const jump = (y) => requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top: y, left: 0, behavior: "instant" })));

  // Opening a stock adds one history entry, so the phone's Back button returns to the list instead of leaving the site.
  const openSymbol = (s) => {
    if (!symRef.current) {
      savedY.current = window.scrollY;
      try { history.pushState({ so: 1 }, ""); } catch { /* ignore */ }
    }
    setSymbol(s);
    jump(0);
  };
  const closeSymbol = () => { setSymbol(null); jump(savedY.current); };
  const backFromSymbol = () => { if (history.state?.so) history.back(); else closeSymbol(); };
  const dropSymbol = () => { // leave the stock view without restoring the old scroll (tab or market changed)
    if (history.state?.so) { try { history.replaceState(null, ""); } catch { /* ignore */ } }
    setSymbol(null);
  };

  useEffect(() => {
    initTranslator();
    const unsub = subscribe((s) => setLang(s.lang));
    const onPop = () => { if (symRef.current) closeSymbol(); };
    window.addEventListener("popstate", onPop);
    let on = true;
    const load = () => api.config().then((c) => on && setCfg(c)).catch(() => {});
    load();
    const t = setInterval(load, 120000); // owner announcements and switches, checked every 2 minutes
    return () => { on = false; clearInterval(t); unsub(); window.removeEventListener("popstate", onPop); };
  }, []);
  useEffect(() => { if (hidden.has(tab)) setTab("buy"); }, [cfg]);

  const setMarket = (m) => { setMarketState(m); try { localStorage.setItem("so:market", m); } catch { /* ignore */ } };

  const submit = (e) => {
    e.preventDefault();
    const s = q.trim().toUpperCase();
    if (s) {
      openSymbol(s);
      setQ("");
    }
  };
  const go = (t) => {
    if (t === "settings" && tab !== "settings") prevTab.current = tab;
    dropSymbol();
    setTab(t);
    setMore(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const inMore = !PRIMARY.includes(tab);
  const langLabel = lang === "tanglish" ? "Tanglish" : lang.split("-")[0].toUpperCase();

  // The voice assistant can open screens and stocks and switch the language.
  const onVoiceAction = (a) => {
    if (a.type === "tab") go(a.target);
    else if (a.type === "stock") openSymbol(a.target);
    else if (a.type === "language") setLanguage(a.code);
  };

  const ann = cfg.announcement;
  const showAnn = ann?.active && ann.text && annOff !== ann.text;

  return (
    <>
      <div className="aurora">
        <i /><i /><i />
      </div>
      <div className="grid-bg" />
      <div className="shell">
        {showAnn && (
          <div className={`ann ${ann.level}`} role="status">
            <span>{ann.text}</span>
            <button className="ann-x" aria-label="Dismiss" onClick={() => { setAnnOff(ann.text); try { sessionStorage.setItem("so:annOff", ann.text); } catch { /* ignore */ } }}><X size={15} /></button>
          </div>
        )}
        <header className="nav">
          <button className="brand notranslate" translate="no" onClick={() => go(tab)}>
            <span className="logo"><Sparkles size={18} /></span>
            Orb<b>is</b> <em>AI</em>
          </button>
          <form className="search" onSubmit={submit}>
            <Search size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search symbol: TCS.NS, AAPL, ^NSEI..." enterKeyHint="search" autoCapitalize="characters" />
          </form>
          <nav className="seg dock" aria-label="Sections">
            {tabs.filter((t) => PRIMARY.includes(t[0])).map(([k, Icon, full, short]) => (
              <button key={k} className={tab === k && !more ? "on" : ""} onClick={() => go(k)}>
                <Icon size={14} /><span className="lbl-full">{full}</span><span className="lbl-short">{short}</span>
              </button>
            ))}
            <button className={more || inMore ? "on" : ""} onClick={() => setMore(!more)} aria-expanded={more}>
              <Menu size={14} /><span className="lbl-full">{inMore && !more ? (TABS.find((t) => t[0] === tab) || [])[2] : "More"}</span><span className="lbl-short">More</span>
            </button>
          </nav>
          <button className="icon-btn notranslate" translate="no" onClick={() => go("settings")} title="Language and settings" aria-label="Language and settings">
            <Languages size={16} /><b>{langLabel}</b>
          </button>
          <div className="seg market">
            {[["IN", "🇮🇳 India"], ["US", "🇺🇸 US"]].map(([k, label]) => (
              <button key={k} className={market === k ? "on" : ""} onClick={() => { setMarket(k); dropSymbol(); }}>
                {label}
              </button>
            ))}
          </div>
        </header>

        {more && (
          <>
            <div className="more-ov" onClick={() => setMore(false)} />
            <div className="more-panel" role="menu">
              {tabs.filter((t) => !PRIMARY.includes(t[0])).map(([k, Icon, full, , desc]) => (
                <button key={k} className={tab === k ? "on" : ""} onClick={() => go(k)}>
                  <span className="mi"><Icon size={18} /></span><span><b>{full}</b><small>{desc}</small></span>
                </button>
              ))}
            </div>
          </>
        )}

        {symbol && (
          <div className="stack">
            <LiveStrip symbol={symbol} />
            <Deepdive symbol={symbol} onBack={backFromSymbol} />
          </div>
        )}

        {/* The list screen is only hidden while a stock is open, never unmounted, so its data and scroll position survive. */}
        <div hidden={!!symbol}>
          {tab === "buy" ? (
            <Buy market={market} onPick={openSymbol} />
          ) : tab === "radar" ? (
            <Radar onPick={openSymbol} />
          ) : tab === "live" ? (
            <Live market={market} onPick={openSymbol} />
          ) : tab === "metals" ? (
            <Metals market={market} />
          ) : HUBS.includes(tab) ? (
            <Hub key={tab} topic={tab} onPick={openSymbol} />
          ) : tab === "guide" ? (
            <Guide market={market} />
          ) : tab === "picks" ? (
            <Picks market={market} onPick={openSymbol} />
          ) : tab === "settings" ? (
            <Settings market={market} setMarket={setMarket} onClose={() => go(prevTab.current)} />
          ) : tab === "admin" ? (
            <Admin />
          ) : (
            <Scanner market={market} onPick={openSymbol} />
          )}
        </div>

        <footer>
          <div className="credit notranslate" translate="no">
            <span className="credit-logo"><Sparkles size={14} /></span>
            <span>Created by <a href="https://github.com/jaydheep" target="_blank" rel="noreferrer">Jaydheep R</a></span>
            <span className="credit-dot">·</span>
            <span>© 2026</span>
          </div>
          <p>Educational project powered by Gemini. Predictions are model opinions, not financial advice. Markets are unpredictable; invest responsibly.</p>
        </footer>
      </div>
      <TranslateToast />
      {cfg.flags?.voice !== false && <Voice market={market} lang={lang} screen={symbol ? `stock ${symbol}` : tab} onAction={onVoiceAction} />}
    </>
  );
}
