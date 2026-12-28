import { useEffect, useState } from "react";
import { AlertTriangle, Bell, Check, ChevronDown, Clock, Pencil, Phone, Send, ShieldCheck, Trash2, X } from "lucide-react";
import "../notify.css";

const BASE = import.meta.env.VITE_API_URL || "";
const TK = "so:sub";
const CC = [["+91", "India +91"], ["+1", "US / Canada +1"], ["+44", "UK +44"], ["+971", "UAE +971"], ["+65", "Singapore +65"], ["+61", "Australia +61"], ["+49", "Germany +49"], ["+33", "France +33"], ["+94", "Sri Lanka +94"], ["+60", "Malaysia +60"], ["+966", "Saudi Arabia +966"], ["+974", "Qatar +974"]];
const HOURS = Array.from({ length: 25 }, (_, i) => i);
const hh = (h) => `${String(h % 24).padStart(2, "0")}:00`;

async function call(path, opts = {}) {
  let tok = "";
  try { tok = localStorage.getItem(TK) || ""; } catch { /* ignore */ }
  const r = await fetch(BASE + path, { ...opts, headers: { "Content-Type": "application/json", ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...opts.headers } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.detail || r.statusText), { status: r.status });
  return j;
}

export default function Notify() {
  const [st, setSt] = useState(null);
  const [sub, setSub] = useState(null);
  const [p, setP] = useState(null); // preferences being edited
  const [cc, setCc] = useState("+91");
  const [num, setNum] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState("phone"); // phone | code
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState({ stocks: true });
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState(null); // { ok, text }
  const [del, setDel] = useState(false);
  const [wait, setWait] = useState(0);

  const ok = (text) => setMsg({ ok: true, text });
  const bad = (e) => setMsg({ ok: false, text: e.message || String(e) });

  useEffect(() => {
    call("/api/notify/status").then(setSt).catch(() => setSt({ can_verify: false, can_send: false, missing: ["the backend"], groups: [] }));
    let tok = "";
    try { tok = localStorage.getItem(TK) || ""; } catch { /* ignore */ }
    if (tok) call("/api/notify/me").then((s) => { setSub(s); setP(s); }).catch((e) => { if (e.status === 401) { try { localStorage.removeItem(TK); } catch { /* ignore */ } } });
  }, []);
  useEffect(() => { if (wait <= 0) return undefined; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const phone = () => cc + num.replace(/\D/g, "").replace(/^0+/, "");
  const run = async (key, fn) => { setBusy(key); setMsg(null); try { await fn(); } catch (e) { bad(e); } finally { setBusy(""); } };

  const sendCode = () => run("send", async () => {
    const r = await call("/api/notify/otp/send", { method: "POST", body: JSON.stringify({ phone: phone() }) });
    setStep("code"); setWait(30); ok(`A 6 digit code was sent to ${r.sent_to}.`);
  });
  const verify = () => run("verify", async () => {
    const r = await call("/api/notify/otp/verify", { method: "POST", body: JSON.stringify({ phone: phone(), code }) });
    try { localStorage.setItem(TK, r.token); } catch { /* ignore */ }
    setSub(r.sub); setP(r.sub); setStep("phone"); setCode(""); setNum(""); setEditing(false);
    ok("Your number is verified and saved.");
  });
  const save = () => run("save", async () => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const s = await call("/api/notify/prefs", { method: "PUT", body: JSON.stringify({ topics: p.topics, market: p.market, channel: p.channel, start: p.start, end: p.end, enabled: p.enabled, tz }) });
    setSub(s); setP(s); ok("Saved. Your updates will start with the next hour.");
  });
  const test = () => run("test", async () => { await call("/api/notify/test", { method: "POST" }); ok("A test message is on its way to your phone."); });
  const remove = () => run("del", async () => {
    await call("/api/notify/me", { method: "DELETE" });
    try { localStorage.removeItem(TK); } catch { /* ignore */ }
    setSub(null); setP(null); setDel(false); ok("Your number and your choices were deleted.");
  });

  const topics = p?.topics || {};
  const toggle = (id) => setP({ ...p, topics: { ...topics, [id]: !topics[id] } });
  const toggleGroup = (g, on) => setP({ ...p, topics: { ...topics, ...Object.fromEntries(g.items.map((i) => [i.id, on])) } });
  const total = Object.values(topics).filter(Boolean).length;

  if (!st) return <div className="card"><div className="skeleton" style={{ height: 120 }} /></div>;
  const form = !sub || editing;

  return (
    <div className="card nt">
      <h3><Bell size={16} /> Updates on my phone</h3>
      <p className="muted nt-note">Verify your number with a code, choose what you want, and Orbis sends you a short message automatically: stocks every hour from 30 minutes after the market opens until it closes, and the other topics every hour.</p>

      {(!st.can_verify || !st.can_send) && (
        <div className="nt-warn"><AlertTriangle size={16} /><div>
          {!st.can_verify ? "Phone updates are not switched on yet." : "Verification works, but sending is not fully set up yet."} The owner must add these on the backend: <b className="mono">{st.missing.join(" · ")}</b>
        </div></div>
      )}

      {sub && !editing && (
        <div className="nt-num">
          <span className="nt-ok"><ShieldCheck size={16} /> Verified</span>
          <b className="mono notranslate" translate="no">{sub.phone_masked}</b>
          <div className="nt-btns">
            <button className="ghost" onClick={() => { setEditing(true); setStep("phone"); setMsg(null); }}><Pencil size={14} /> Change number</button>
            <button className="ghost" disabled={busy === "test" || !st.can_send} onClick={test}><Send size={14} /> Send a test</button>
          </div>
        </div>
      )}

      {form && (
        <div className="nt-form">
          {editing && <div className="nt-edit">Changing your number needs a new code sent to the new number. Your choices stay the same.</div>}
          {step === "phone" ? (
            <div className="nt-row">
              <select value={cc} onChange={(e) => setCc(e.target.value)} className="notranslate" translate="no">{CC.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <input inputMode="tel" value={num} onChange={(e) => setNum(e.target.value)} placeholder="Mobile number" autoComplete="tel-national" />
              <button className="bp-btn nt-go" disabled={busy === "send" || num.replace(/\D/g, "").length < 6 || !st.can_verify} onClick={sendCode}><Phone size={15} /> {busy === "send" ? "Sending..." : "Send code"}</button>
            </div>
          ) : (
            <div className="nt-row">
              <input inputMode="numeric" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} placeholder="6 digit code" autoComplete="one-time-code" />
              <button className="bp-btn nt-go" disabled={busy === "verify" || code.replace(/\D/g, "").length < 4} onClick={verify}><Check size={15} /> {busy === "verify" ? "Checking..." : "Verify"}</button>
              <button className="ghost" disabled={wait > 0 || busy === "send"} onClick={sendCode}>{wait > 0 ? `Resend in ${wait}s` : "Resend code"}</button>
            </div>
          )}
          <div className="nt-btns">
            {step === "code" && <button className="ghost" onClick={() => { setStep("phone"); setCode(""); }}>Use a different number</button>}
            {editing && <button className="ghost" onClick={() => { setEditing(false); setStep("phone"); setMsg(null); }}><X size={14} /> Cancel</button>}
          </div>
        </div>
      )}

      {msg && <div className={`nt-msg ${msg.ok ? "ok" : "no"}`}>{msg.text}</div>}

      {sub && p && !editing && (
        <>
          <div className="se-row">
            <span>Send me updates</span>
            <label className="vs-sw"><input type="checkbox" checked={p.enabled} onChange={(e) => setP({ ...p, enabled: e.target.checked })} /><i /></label>
          </div>

          <h4 className="se-h">What do you want to receive? ({total} selected)</h4>
          <div className="nt-groups">
            {st.groups.map((g) => {
              const n = g.items.filter((i) => topics[i.id]).length;
              return (
                <div key={g.id} className={`nt-g ${open[g.id] ? "open" : ""}`}>
                  <button className="nt-gh" onClick={() => setOpen({ ...open, [g.id]: !open[g.id] })} aria-expanded={!!open[g.id]}>
                    <b>{g.label}</b><span className={`nt-n ${n ? "on" : ""}`}>{n} of {g.items.length}</span><ChevronDown size={17} />
                  </button>
                  {open[g.id] && (
                    <div className="nt-gb">
                      {g.items.map((i) => (<label key={i.id}><input type="checkbox" checked={!!topics[i.id]} onChange={() => toggle(i.id)} /><span>{i.label}</span></label>))}
                      <div className="nt-all"><button onClick={() => toggleGroup(g, true)}>Select all</button><button onClick={() => toggleGroup(g, false)}>Clear</button></div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="se-row">
            <span>Market for stock updates</span>
            <div className="seg">{[["IN", "India"], ["US", "US"]].map(([k, l]) => <button key={k} className={p.market === k ? "on" : ""} onClick={() => setP({ ...p, market: k })}>{l}</button>)}</div>
          </div>
          <div className="se-row">
            <span><Clock size={14} style={{ verticalAlign: -2 }} /> Other topics between</span>
            <div className="nt-hours">
              <select value={p.start} onChange={(e) => setP({ ...p, start: +e.target.value })}>{HOURS.slice(0, 24).map((h) => <option key={h} value={h}>{hh(h)}</option>)}</select>
              <span>and</span>
              <select value={p.end} onChange={(e) => setP({ ...p, end: +e.target.value })}>{HOURS.slice(1).map((h) => <option key={h} value={h}>{hh(h)}</option>)}</select>
            </div>
          </div>
          <div className="se-row">
            <span>Send as</span>
            <div className="seg">{[["sms", "SMS"], ["whatsapp", "WhatsApp"]].map(([k, l]) => <button key={k} className={p.channel === k ? "on" : ""} onClick={() => setP({ ...p, channel: k })}>{l}</button>)}</div>
          </div>
          <small className="muted">Stock updates follow the market: 30 minutes after it opens, then every hour, then at the close. WhatsApp only works if the owner has set up WhatsApp messaging, so SMS is the safe choice. Message and data charges from your operator may apply.</small>

          <div className="nt-btns nt-end">
            <button className="bp-btn nt-go" disabled={busy === "save"} onClick={save}>{busy === "save" ? "Saving..." : "Save my choices"}</button>
            {!del ? <button className="ghost" onClick={() => setDel(true)}><Trash2 size={14} /> Stop and delete my number</button>
              : <><button className="ghost nt-danger" disabled={busy === "del"} onClick={remove}>Yes, delete everything</button><button className="ghost" onClick={() => setDel(false)}>No</button></>}
          </div>
        </>
      )}
    </div>
  );
}
