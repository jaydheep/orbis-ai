import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Activity, AlertTriangle, Check, Database, Eye, Gauge, KeyRound, LogOut, Megaphone, Play, RefreshCw, Server, ShieldCheck, Sparkles, ToggleLeft, Trash2, Users, X, Zap,
} from "lucide-react";
import "../admin.css";

const BASE = import.meta.env.VITE_API_URL || "";
const TK = "so:adm";
const TABS = [["buy", "Buy Stocks"], ["radar", "Invest Now"], ["live", "Live Updates"], ["metals", "Gold & Silver"], ["ai", "Tech & AI"], ["crypto", "Crypto"], ["economy", "Economy"], ["world", "World Markets"], ["sectors", "Sectors"], ["guide", "Order Guide"], ["picks", "Quick Picks"], ["scan", "Scanner"]];
const tip = { background: "rgba(10,12,28,.94)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 12 };
const age = (s) => (s == null ? "-" : s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`);

async function call(path, opts = {}) {
  const t = sessionStorage.getItem(TK);
  const r = await fetch(BASE + path, { ...opts, headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}), ...opts.headers } });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { sessionStorage.removeItem(TK); throw Object.assign(new Error(j.detail || "Please sign in"), { auth: true }); }
  if (!r.ok) throw new Error(j.detail || r.statusText);
  return j;
}
const Pill = ({ ok, children }) => <span className={`ad-pill ${ok ? "ok" : "no"}`}>{ok ? <Check size={12} /> : <X size={12} />}{children}</span>;

function Login({ onIn }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      const j = await call("/api/admin/login", { method: "POST", body: JSON.stringify({ password: pw }) });
      sessionStorage.setItem(TK, j.token);
      try { localStorage.setItem("so:isAdmin", "1"); } catch { /* ignore */ }
      onIn();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <div className="stack fade">
      <section className="hero"><span className="pill"><ShieldCheck size={13} style={{ verticalAlign: -2 }} /> Owner console</span><h1>Admin <span className="grad">sign in</span></h1><p>Only the owner can open this. Set the password with the ADMIN_PASSWORD variable on the backend.</p></section>
      <form className="card ad-login" onSubmit={go}>
        <label><KeyRound size={15} /> Password<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" autoFocus /></label>
        {err && <div className="ad-err"><AlertTriangle size={14} /> {err}</div>}
        <button className="bp-btn" disabled={!pw || busy}>{busy ? "Checking..." : "Sign in"}</button>
      </form>
    </div>
  );
}

export default function Admin() {
  const [authed, setAuthed] = useState(!!sessionStorage.getItem(TK));
  const [d, setD] = useState(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [ann, setAnn] = useState(null);
  const [flags, setFlags] = useState(null);
  const [limit, setLimit] = useState(250);
  const [tests, setTests] = useState({});

  const load = async (initial = false) => {
    try {
      const j = await call("/api/admin/overview");
      setD(j); setErr("");
      if (initial) { setAnn(j.config.announcement); setFlags(j.config.flags); setLimit(j.config.gemini_daily_limit); }
    } catch (e) { if (e.auth) setAuthed(false); else setErr(e.message); }
  };
  useEffect(() => {
    if (!authed) return undefined;
    load(true);
    const t = setInterval(() => load(false), 20000);
    return () => clearInterval(t);
  }, [authed]);

  const run = async (key, fn, ok) => {
    setBusy(key); setMsg("");
    try { const r = await fn(); setMsg(typeof ok === "function" ? ok(r) : ok); await load(); } catch (e) { if (e.auth) setAuthed(false); else setMsg(`Failed: ${e.message}`); } finally { setBusy(""); }
  };
  const saveCfg = (body, ok) => run("cfg", () => call("/api/admin/config", { method: "PUT", body: JSON.stringify(body) }), ok);
  const test = async (what) => {
    setTests((t) => ({ ...t, [what]: { busy: true } }));
    try { const r = await call("/api/admin/test", { method: "POST", body: JSON.stringify({ what }) }); setTests((t) => ({ ...t, [what]: r })); }
    catch (e) { if (e.auth) setAuthed(false); else setTests((t) => ({ ...t, [what]: { ok: false, detail: e.message } })); }
  };
  const logout = () => { sessionStorage.removeItem(TK); setAuthed(false); setD(null); };

  if (!authed) return <Login onIn={() => setAuthed(true)} />;
  if (err && !d) return (<div className="card err"><AlertTriangle /> {err}<button className="ghost" onClick={() => load(true)}>Retry</button><button className="ghost" onClick={logout}>Sign out</button></div>);
  if (!d || !ann || !flags) return <div className="stack"><div className="skeleton" style={{ height: 160 }} /><div className="skeleton" style={{ height: 320 }} /></div>;

  const t = d.days[d.days.length - 1];
  const g = d.today.gemini;
  const gTotal = g.total || 0;
  const pctUsed = Math.min(100, Math.round((gTotal / limit) * 100));
  const chart = d.days.map((x) => ({ d: x.date.slice(5), Requests: x.requests, Errors: x.errors, Gemini: x.gemini, Visitors: x.unique }));
  const setup = [
    ["Gemini API key", d.env.gemini_key, "GEMINI_API_KEY"], ["Admin password", true, "ADMIN_PASSWORD"], ["Persistent storage (Upstash Redis)", d.storage.persistent, "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN"],
    ["Reliable translation (Google Cloud key)", d.env.translate_key, "GOOGLE_TRANSLATE_API_KEY"], ["Separate admin secret", d.env.separate_secret, "ADMIN_SECRET"],
  ];

  return (
    <div className="stack fade">
      <section className="hero ad-head">
        <span className="pill"><ShieldCheck size={13} style={{ verticalAlign: -2 }} /> Owner console</span>
        <h1>Admin <span className="grad">dashboard</span></h1>
        <div className="ad-top">
          <button className="ghost" onClick={() => load()}><RefreshCw size={14} /> Refresh</button>
          <button className="ghost" onClick={logout}><LogOut size={14} /> Sign out</button>
          <small className="muted">Updates every 20 s</small>
        </div>
      </section>
      {msg && <div className="ad-msg">{msg}</div>}
      {!d.storage.persistent && <div className="ad-warn"><Database size={16} /> Storage is in memory. Analytics, the error log and your settings reset whenever the server restarts. Connect a free Upstash Redis (Vercel, Storage tab) for permanent data.</div>}
      {d.storage.error && <div className="ad-warn"><AlertTriangle size={16} /> Redis problem: {d.storage.error}</div>}

      <div className="ad-grid4">
        <div className="card"><span><Activity size={13} /> Requests today</span><b className="mono">{t.requests.toLocaleString()}</b></div>
        <div className="card"><span><Users size={13} /> Unique visitors today</span><b className="mono">{t.unique}</b></div>
        <div className="card"><span><AlertTriangle size={13} /> Server errors today</span><b className={`mono ${t.errors ? "down" : "up"}`}>{t.errors}</b></div>
        <div className="card"><span><Sparkles size={13} /> Gemini calls today</span><b className="mono">{gTotal}</b></div>
      </div>

      <div className="card">
        <h3><Gauge size={16} /> Gemini quota (estimate)</h3>
        <div className="ad-bar"><i style={{ width: `${pctUsed}%` }} className={pctUsed > 85 ? "hot" : ""} /></div>
        <div className="ad-qrow">
          <span><b className="mono">{gTotal}</b> of about <label className="ad-inl"><input type="number" min="1" value={limit} onChange={(e) => setLimit(+e.target.value || 1)} /></label> calls today ({pctUsed}%)</span>
          <button className="ghost" onClick={() => saveCfg({ gemini_daily_limit: limit }, "Quota estimate saved.")}>Save</button>
        </div>
        <div className="ad-chips"><span>Succeeded {g.ok || 0}</span><span className={g["429"] ? "bad" : ""}>Rate limited (429) {g["429"] || 0}</span><span className={g.err ? "bad" : ""}>Other errors {g.err || 0}</span></div>
        <small className="muted">This counts calls made by this app. The real free limit depends on the model, so check Google AI Studio and put the number you see there in the box.</small>
      </div>

      <div className="card">
        <h3><Activity size={16} /> Last 7 days</h3>
        <div style={{ height: 240 }}><ResponsiveContainer><BarChart data={chart}>
          <CartesianGrid stroke="rgba(255,255,255,.05)" vertical={false} />
          <XAxis dataKey="d" stroke="#6b7194" tickLine={false} /><YAxis stroke="#6b7194" tickLine={false} axisLine={false} width={40} />
          <Tooltip contentStyle={tip} cursor={{ fill: "rgba(255,255,255,.04)" }} />
          <Bar dataKey="Requests" fill="#7c5cff" radius={[4, 4, 0, 0]} /><Bar dataKey="Gemini" fill="#00d4ff" radius={[4, 4, 0, 0]} /><Bar dataKey="Visitors" fill="#2dffb0" radius={[4, 4, 0, 0]} /><Bar dataKey="Errors" fill="#ff4d7a" radius={[4, 4, 0, 0]} />
        </BarChart></ResponsiveContainer></div>
      </div>

      <div className="card">
        <h3><Server size={16} /> Which screens and APIs are used today</h3>
        <div className="scroll"><table className="ad-t">
          <thead><tr><th>API</th><th>Calls</th><th>Errors</th><th>Avg ms</th><th>p95 ms</th><th>Gemini</th></tr></thead>
          <tbody>{d.today.paths.map((p) => (<tr key={p.path}><td className="mono">{p.path}</td><td className="mono">{p.count}</td><td className={`mono ${p.errors ? "down" : ""}`}>{p.errors}</td><td className="mono">{p.avg_ms ?? "-"}</td><td className="mono">{p.p95_ms ?? "-"}</td><td className="mono">{p.gemini || "-"}</td></tr>))}</tbody>
        </table></div>
        {d.today.paths.length === 0 && <p className="muted">No traffic recorded yet today.</p>}
      </div>

      <div className="card">
        <h3><Zap size={16} /> Connections</h3>
        <div className="ad-chips">
          <Pill ok={d.env.gemini_key}>Gemini key</Pill><Pill ok={d.storage.persistent}>Permanent storage</Pill><Pill ok={d.env.translate_key}>Google Cloud Translate</Pill>
        </div>
        <div className="ad-tests">
          {[["yahoo", "Yahoo Finance"], ["news", "Google News"], ["translate", "Translation"], ["gemini", "Gemini (uses 1 call)"]].map(([k, l]) => (
            <div key={k}><button className="ghost" disabled={tests[k]?.busy} onClick={() => test(k)}><Play size={13} /> Test {l}</button>
              {tests[k] && !tests[k].busy && <span className={`ad-res ${tests[k].ok ? "ok" : "no"}`}>{tests[k].ok ? "OK" : "Failed"} · {tests[k].ms ?? ""} ms · {tests[k].detail}</span>}{tests[k]?.busy && <span className="muted"> testing...</span>}</div>
          ))}
        </div>
        <small className="muted">Server: {d.instance.env} · region {d.instance.region} · Python {d.instance.python} · up {age(d.instance.uptime_s)} {d.instance.commit && `· build ${d.instance.commit}`}</small>
      </div>

      <div className="card">
        <h3><Database size={16} /> Caches and actions</h3>
        <div className="ad-btns">
          <button className="ghost" disabled={!!busy} onClick={() => run("all", () => call("/api/admin/action", { method: "POST", body: JSON.stringify({ action: "clear", ids: ["all"] }) }), "All caches cleared.")}><Trash2 size={14} /> Clear everything</button>
          {["IN", "US"].map((m) => (<button key={m} className="ghost" disabled={!!busy} onClick={() => run("buy" + m, () => call("/api/admin/action", { method: "POST", body: JSON.stringify({ action: "rerun_buy", market: m }) }), (r) => `Research ${m} done. Live Google: ${r.grounded ? "yes" : "no"}. Picks: ${r.picks.join(", ")}`)}><RefreshCw size={14} className={busy === "buy" + m ? "spin" : ""} /> Re-run Buy research {m}</button>))}
        </div>
        <div className="scroll"><table className="ad-t">
          <thead><tr><th>Cache</th><th>Entries</th><th>Newest</th><th /></tr></thead>
          <tbody>{d.caches.map((c) => (<tr key={c.id}><td>{c.name}</td><td className="mono">{c.entries}</td><td className="mono">{age(c.newest_age_s)}</td><td><button className="ad-mini" disabled={!!busy} onClick={() => run(c.id, () => call("/api/admin/action", { method: "POST", body: JSON.stringify({ action: "clear", ids: [c.id] }) }), `${c.name} cleared.`)}>Clear</button></td></tr>))}</tbody>
        </table></div>
      </div>

      <div className="card">
        <h3><Megaphone size={16} /> Announcement for all visitors</h3>
        <textarea className="ad-ta" rows={2} maxLength={300} value={ann.text} onChange={(e) => setAnn({ ...ann, text: e.target.value })} placeholder="For example: Markets are closed for the holiday. Live updates resume tomorrow." />
        <div className="ad-btns">
          <div className="seg">{[["info", "Info"], ["warn", "Warning"], ["critical", "Critical"]].map(([k, l]) => <button key={k} className={ann.level === k ? "on" : ""} onClick={() => setAnn({ ...ann, level: k })}>{l}</button>)}</div>
          <label className="ad-sw"><input type="checkbox" checked={ann.active} onChange={(e) => setAnn({ ...ann, active: e.target.checked })} /><i /> Show it</label>
          <button className="bp-btn ad-save" disabled={busy === "cfg"} onClick={() => saveCfg({ announcement: ann }, "Announcement saved. Visitors see it within a minute.")}>Save</button>
        </div>
        {ann.text && <div className={`ann ${ann.level} ad-prev`}>{ann.text}</div>}
      </div>

      <div className="card">
        <h3><ToggleLeft size={16} /> Feature switches</h3>
        <div className="ad-row"><span>Voice assistant (the mic button)</span><label className="ad-sw"><input type="checkbox" checked={flags.voice} onChange={(e) => setFlags({ ...flags, voice: e.target.checked })} /><i /></label></div>
        <p className="muted ad-sub"><Eye size={13} /> Screens visitors can see (untick to hide one, for example to save Gemini quota):</p>
        <div className="ad-tabs">{TABS.map(([k, l]) => (<label key={k}><input type="checkbox" checked={!flags.hidden_tabs.includes(k)} onChange={(e) => setFlags({ ...flags, hidden_tabs: e.target.checked ? flags.hidden_tabs.filter((x) => x !== k) : [...flags.hidden_tabs, k] })} />{l}</label>))}</div>
        <button className="bp-btn ad-save" disabled={busy === "cfg"} onClick={() => saveCfg({ flags }, "Switches saved. Visitors see the change within a minute.")}>Save switches</button>
      </div>

      <div className="card">
        <h3><AlertTriangle size={16} /> Recent server errors</h3>
        {d.errors.length === 0 ? <p className="muted">No errors recorded.</p> : <div className="scroll"><table className="ad-t"><thead><tr><th>Time (UTC)</th><th>Path</th><th>Status</th><th>Message</th></tr></thead>
          <tbody>{d.errors.map((e, i) => (<tr key={i}><td className="mono">{e.t.slice(5, 19).replace("T", " ")}</td><td className="mono">{e.path}</td><td className="mono down">{e.status}</td><td>{e.msg}</td></tr>))}</tbody></table></div>}
      </div>

      <div className="card">
        <h3><KeyRound size={16} /> Setup checklist</h3>
        <div className="ad-setup">{setup.map(([n, ok, v]) => (<div key={n}><Pill ok={ok}>{n}</Pill><small className="mono muted">{v}</small></div>))}</div>
        <small className="muted">These are environment variables on the backend Vercel project (Settings, Environment Variables). Change them there, then redeploy. The app never shows their values.</small>
      </div>

      <div className="card bp-note"><ShieldCheck size={16} /> There are no user accounts in this app, so this console is for you, the owner: traffic, health, quota, caches, announcements and switches. Visitor counts use an anonymous random id and no personal data. Counters are approximate.</div>
    </div>
  );
}
