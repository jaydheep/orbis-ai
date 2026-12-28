import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, ChevronDown, Globe, Languages, Loader2, Search, Settings as SettingsIcon, Trash2, X } from "lucide-react";
import { LANGS, POPULAR, getLang, getScope, retry, setLanguage, setScope, subscribe } from "../i18n.js";
import VoiceSetup from "./VoiceSetup.jsx";
import Notify from "./Notify.jsx";
import "../i18n.css";
import "../settings2.css";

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

// A compact drop-down: the list scrolls inside its own small box, so the whole page does not have to scroll past 130 languages.
function LangPicker({ lang, pick }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const cur = LANGS.find((l) => l[0] === lang);
  const ordered = useMemo(() => {
    const first = ["en", "tanglish", ...POPULAR];
    const set = new Set(first);
    const rest = LANGS.filter((l) => !set.has(l[0])).sort((a, b) => a[1].localeCompare(b[1]));
    return [...first.map((c) => LANGS.find((l) => l[0] === c)).filter(Boolean), ...rest];
  }, []);
  const t = q.trim().toLowerCase();
  const list = ordered.filter((l) => !t || `${l[0]} ${l[1]} ${l[2]}`.toLowerCase().includes(t));
  const choose = (c) => { pick(c); setOpen(false); setQ(""); };
  return (
    <div className="lp notranslate" translate="no">
      <button className={`lp-btn ${open ? "open" : ""}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        <span><b>{cur?.[2]}</b><small>{cur?.[1]} · tap to change ({LANGS.length - 1} languages)</small></span><ChevronDown size={18} />
      </button>
      {open && (
        <div className="lp-pop">
          <label className="se-find"><Search size={15} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a language" />{q && <button type="button" className="se-clear" onClick={() => setQ("")} aria-label="Clear search"><X size={15} /></button>}</label>
          <div className="lp-list" role="listbox">
            {list.map((l, i) => (
              <div key={l[0]}>
                {!t && i === 0 && <div className="lp-sep">Main</div>}
                {!t && i === 2 && <div className="lp-sep">Popular</div>}
                {!t && i === 2 + POPULAR.length && <div className="lp-sep">All languages A to Z</div>}
                <button className={`lp-row ${lang === l[0] ? "on" : ""}`} onClick={() => choose(l[0])} role="option" aria-selected={lang === l[0]}>
                  <span><b>{l[2]}</b><small>{l[1]}</small></span>{lang === l[0] && <Check size={16} />}
                </button>
              </div>
            ))}
            {list.length === 0 && <p className="muted" style={{ padding: 12 }}>No language found.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Settings({ market, setMarket, onClose }) {
  const [lang, setLang] = useState(getLang());
  const [scope, setScopeState] = useState(getScope());
  useEffect(() => subscribe((s) => setLang(s.lang)), []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const pick = (code) => { setLanguage(code); setLang(code); };
  const pickScope = (v) => { setScope(v); setScopeState(v); };
  const quick = ["en", "tanglish", "ta", "hi", "te", "ml", "kn"].map((c) => LANGS.find((l) => l[0] === c));

  return (
    <div className="stack fade">
      <section className="hero se-head">
        <button className="se-x" onClick={onClose} aria-label="Close settings" title="Close"><X size={20} /></button>
        <span className="pill"><SettingsIcon size={13} style={{ verticalAlign: -2 }} /> Settings</span>
        <h1>Make it <span className="grad">yours.</span></h1>
        <p>Choose your language, who can talk to the voice assistant, and the updates you want on your phone.</p>
      </section>

      <div className="card">
        <h3><Languages size={16} /> Language</h3>
        <LangPicker lang={lang} pick={pick} />
        <div className="lp-quick notranslate" translate="no">{quick.map((l) => <button key={l[0]} className={lang === l[0] ? "on" : ""} onClick={() => pick(l[0])}>{l[0] === "tanglish" ? "Tanglish" : l[2]}</button>)}</div>

        {lang !== "en" && (
          <>
            <div className="se-row" style={{ marginTop: 14 }}>
              <span>What to translate</span>
              <div className="seg">{[["auto", "Auto"], ["all", "Everything"], ["prose", "Paragraphs and news only"]].map(([k, l]) => <button key={k} className={scope === k ? "on" : ""} onClick={() => pickScope(k)}>{l}</button>)}</div>
            </div>
            <p className="muted se-hint">Auto: Tanglish changes only paragraphs, descriptions and news, so tabs, buttons and headings stay in English. Other languages change everything. Names such as Gemini, coins, companies and tickers always stay in English.</p>
          </>
        )}
        {lang === "en" && <p className="muted se-hint">Tanglish shows Tamil written in English letters, for example "market romba strong-ah irukku".</p>}
      </div>

      <Notify />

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
          <button className="ghost" onClick={() => { Object.keys(localStorage).filter((k) => k.startsWith("so:") && !["so:lang", "so:market", "so:vp", "so:fp", "so:voice2", "so:trscope", "so:sub"].includes(k)).forEach((k) => localStorage.removeItem(k)); location.reload(); }}><Trash2 size={14} /> Clear</button>
        </div>
      </div>

      <button className="se-float" onClick={onClose}><X size={18} /> Close</button>
    </div>
  );
}
