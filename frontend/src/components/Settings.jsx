import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Globe, Languages, Loader2, Search, Settings as SettingsIcon, Trash2, X } from "lucide-react";
import { LANGS, POPULAR, getLang, getScope, retry, setLanguage, setScope, subscribe } from "../i18n.js";
import VoiceSetup from "./VoiceSetup.jsx";
import "../i18n.css";

export function TranslateToast() {
  const [s, setS] = useState({ lang: getLang(), pending: 0, error: null });
  useEffect(() => subscribe(setS), []);
  if (s.lang === "en" || (!s.pending && !s.error)) return null;
  const L = LANGS.find((l) => l[0] === s.lang);
  return (
    <div className="tr-toast notranslate" translate="no" onClick={s.error ? retry : undefined}>
      {s.error ? <><AlertTriangle size={16} /> <span>{s.error} · tap to retry</span></> : <><Loader2 size={16} className="spin" /> <span>{L?.[2]} · {s.pending}</span></>}
    </div>
  );
}

export default function Settings({ market, setMarket, onClose }) {
  const [lang, setLang] = useState(getLang());
  const [scope, setScopeState] = useState(getScope());
  const [q, setQ] = useState("");
  useEffect(() => subscribe((s) => setLang(s.lang)), []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const pick = (code) => { setLanguage(code); setLang(code); };
  const pickScope = (v) => { setScope(v); setScopeState(v); };
  const cur = LANGS.find((l) => l[0] === lang);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return LANGS.filter((l) => l[0] !== "en" && l[0] !== "tanglish" && (!t || `${l[0]} ${l[1]} ${l[2]}`.toLowerCase().includes(t)));
  }, [q]);
  const popular = POPULAR.map((c) => LANGS.find((l) => l[0] === c)).filter(Boolean);
  const Btn = ({ l, big }) => (
    <button className={`se-lang ${lang === l[0] ? "on" : ""} ${big ? "big" : ""}`} onClick={() => pick(l[0])}>
      <b>{l[2]}</b><small>{l[1]}</small>{lang === l[0] && <Check size={15} className="se-ck" />}
    </button>
  );

  return (
    <div className="stack fade">
      <section className="hero se-head">
        <button className="se-x" onClick={onClose} aria-label="Close settings" title="Close"><X size={20} /></button>
        <span className="pill"><SettingsIcon size={13} style={{ verticalAlign: -2 }} /> Settings</span>
        <h1>Make it <span className="grad">yours.</span></h1>
        <p>Choose your language and the whole site changes, every screen, every message. Set up your voice for the assistant.</p>
      </section>

      <div className="card">
        <h3><Languages size={16} /> Language</h3>
        <div className="se-now">
          <span className="muted">Showing in</span>
          <b className="notranslate" translate="no">{cur?.[2]}</b>
          {lang !== "en" && <button className="ghost" onClick={() => pick("en")}>Back to English</button>}
        </div>

        {lang !== "en" && (
          <>
            <div className="se-row">
              <span>What to translate</span>
              <div className="seg">{[["auto", "Auto"], ["all", "Everything"], ["prose", "Paragraphs and news only"]].map(([k, l]) => <button key={k} className={scope === k ? "on" : ""} onClick={() => pickScope(k)}>{l}</button>)}</div>
            </div>
            <p className="muted se-hint">Auto: Tanglish changes only paragraphs, descriptions and news, so tabs, buttons and headings stay in English. Other languages change everything. Names such as Gemini, coins, companies and tickers always stay in English.</p>
          </>
        )}

        <div className="se-feat notranslate" translate="no">
          <Btn l={LANGS[0]} big />
          <Btn l={LANGS[1]} big />
        </div>
        <p className="muted se-hint">Tanglish shows Tamil written in English letters, for example "market romba strong-ah irukku".</p>

        <h4 className="se-h">Popular</h4>
        <div className="se-grid notranslate" translate="no">{popular.map((l) => <Btn key={l[0]} l={l} />)}</div>

        <h4 className="se-h">All languages ({LANGS.length - 2})</h4>
        <label className="se-find"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a language" />{q && <button type="button" className="se-clear" onClick={() => setQ("")} aria-label="Clear search"><X size={15} /></button>}</label>
        <div className="se-grid notranslate" translate="no">{list.map((l) => <Btn key={l[0]} l={l} />)}</div>
        {list.length === 0 && <p className="muted">No language found.</p>}
      </div>

      <VoiceSetup />

      <div className="card se-info">
        <h3><Globe size={16} /> How translation works</h3>
        <ul>
          <li>Text on every screen is translated automatically, including new screens and live news. Prices, tickers, coin and company names and numbers stay as they are.</li>
          <li>The first time you open a screen in a new language it can take a few seconds. After that it is saved on your device.</li>
          <li>It is machine translation, so financial terms can be a little imperfect. The English original is always one tap away.</li>
        </ul>
      </div>

      <div className="card">
        <h3><SettingsIcon size={16} /> Preferences</h3>
        <div className="se-row">
          <span>Default market</span>
          <div className="seg">{[["IN", "India"], ["US", "US"]].map(([k, l]) => <button key={k} className={market === k ? "on" : ""} onClick={() => setMarket(k)}>{l}</button>)}</div>
        </div>
        <div className="se-row">
          <span>Saved data on this device (research, translations)</span>
          <button className="ghost" onClick={() => { Object.keys(localStorage).filter((k) => k.startsWith("so:") && !["so:lang", "so:market", "so:vp", "so:voice2", "so:trscope"].includes(k)).forEach((k) => localStorage.removeItem(k)); location.reload(); }}><Trash2 size={14} /> Clear</button>
        </div>
      </div>

      <button className="se-float" onClick={onClose}><X size={18} /> Close</button>
    </div>
  );
}
