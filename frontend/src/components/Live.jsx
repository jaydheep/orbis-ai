import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Bell, BellOff, Clock, RefreshCw, Zap, Ban, Rocket, Radio } from "lucide-react";
import { api } from "../api.js";
import { money, pct, tone } from "../util.js";
import "../live.css";

const fmtCd = (s) => {
  if (s <= 0) return "any moment";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return `${d ? d + "d " : ""}${h ? h + "h " : ""}${m}m ${String(x).padStart(2, "0")}s`;
};
const STATUS = { LIVE: "Market is LIVE", PRE_OPEN: "Pre-open", CLOSED: "Market closed" };

export default function Live({ market, onPick }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [sel, setSel] = useState(null);
  const [auto, setAuto] = useState(true);
  const [notify, setNotify] = useState(false);
  const [now, setNow] = useState(Date.now());
  const manual = useRef(false);
  const lastLatest = useRef(null);
  const notifyRef = useRef(false);
  const firedFor = useRef(null);
  notifyRef.current = notify;

  const load = () =>
    api.live(market).then((r) => {
      setD(r);
      setErr(null);
      if (!manual.current) setSel(r.latest);
      if (lastLatest.current != null && r.latest != null && r.latest > lastLatest.current &&
          notifyRef.current && "Notification" in window && Notification.permission === "granted") {
        const cp = r.checkpoints[r.latest];
        new Notification(`${market === "IN" ? "India" : "US"} market update ${cp.label}`, { body: cp.snapshot?.note?.headline || "A new update is ready" });
      }
      lastLatest.current = r.latest;
    }).catch((e) => setErr(e.message));

  useEffect(() => {
    setD(null); setErr(null); setSel(null);
    manual.current = false; lastLatest.current = null; firedFor.current = null;
    load();
  }, [market]);

  useEffect(() => {
    if (!auto) return;
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [auto, market]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const toggleNotify = async () => {
    if (notify) return setNotify(false);
    if (!("Notification" in window)) return alert("This browser does not support notifications.");
    const p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    setNotify(p === "granted");
  };

  const secs = d?.next_update_at ? Math.max(0, Math.round((Date.parse(d.next_update_at) - now) / 1000)) : null;
  useEffect(() => {
    if (d?.next_update_at && secs === 0 && firedFor.current !== d.next_update_at) {
      firedFor.current = d.next_update_at;
      setTimeout(load, 4000);
    }
  }, [secs]);

  if (err && !d) return (<div className="card err"><AlertTriangle /> {err}<button className="ghost" onClick={load}>Retry</button></div>);
  if (!d) return (<div className="stack"><div className="skeleton" style={{ height: 120 }} /><div className="skeleton" style={{ height: 420 }} /><p className="muted center">Fetching intraday prices...</p></div>);

  const cp = sel != null ? d.checkpoints[sel] : null;
  const snap = cp?.snapshot;
  const note = snap?.note;
  const sm = snap?.summary;
  const rows = snap ? [...snap.rows].sort((a, b) => b.chg_open - a.chg_open) : [];
  const nextIdx = d.checkpoints.findIndex((c) => c.status === "upcoming");

  return (
    <div className="stack fade">
      <div className="lv-top card">
        <div className="lv-left">
          <span className={`lv-status ${d.status}`}><i />{STATUS[d.status]}</span>
          <h1>Live market updates</h1>
          <p className="muted">{market === "IN" ? "NSE" : "US"} hours {d.hours.open} - {d.hours.close} ({d.tz}). First update 30 minutes after the open, then every hour until the close.</p>
        </div>
        <div className="lv-right">
          {secs != null && (<div className="lv-count"><span><Clock size={13} /> Next update {d.next_update_label}</span><b className="mono">{fmtCd(secs)}</b></div>)}
          <div className="lv-btns">
            <button className={`ghost ${auto ? "on" : ""}`} onClick={() => setAuto(!auto)}><RefreshCw size={14} /> Auto-refresh {auto ? "on" : "off"}</button>
            <button className={`ghost ${notify ? "on" : ""}`} onClick={toggleNotify}>{notify ? <Bell size={14} /> : <BellOff size={14} />} Notify me</button>
          </div>
        </div>
      </div>

      {d.status !== "LIVE" && (
        <div className="card warn">
          {d.status === "CLOSED" && d.is_today ? `Today's session (${d.session_date}) has ended. All updates are below.` : `Showing the last trading session (${d.session_date}). New updates start when the market opens.`}
        </div>
      )}

      <div className="lv-line">
        {d.checkpoints.map((c, k) => (
          <button key={c.time} disabled={c.status !== "done"} className={`lv-step ${c.status} ${k === nextIdx ? "next" : ""} ${k === sel ? "sel" : ""}`}
            onClick={() => { manual.current = k !== d.latest; setSel(k); }}>
            <i />
            <b className="mono">{c.label}</b>
            <small>{k === d.checkpoints.length - 1 ? "Close" : c.minutes === 30 ? "+30 min" : `+${Math.round(c.minutes / 60 * 10) / 10}h`}</small>
          </button>
        ))}
      </div>

      {!snap ? (
        <div className="card center"><p className="muted">No update yet. The first one arrives at {d.checkpoints[0]?.label}.</p></div>
      ) : (
        <>
          <div className={`card lv-note ${sm.mood}`}>
            <div className="lv-nhead">
              <span className={`badge ${sm.mood === "Bullish" ? "bullish" : sm.mood === "Bearish" ? "bearish" : "neutral"}`}>{note?.mood || sm.mood}</span>
              <span className="muted mono">Update {cp.label} · {note?.source === "gemini" ? "Written by Gemini" : "Rule-based summary"}</span>
            </div>
            <h2>{note?.headline}</h2>
            <div className="lv-cols">
              <div><h4>What happened</h4><p>{note?.what_happened}</p></div>
              <div><h4>What to watch next</h4><p>{note?.watch_next}</p></div>
            </div>
          </div>

          <div className="lv-tiles">
            {sm.index && (<div className="card"><span>{sm.index.name}</span><b className="mono">{Number(sm.index.price).toLocaleString()}</b><small className={tone(sm.index.chg_open)}>{pct(sm.index.chg_open, 2)} since open</small></div>)}
            <div className="card"><span>Stocks up / down</span><b className="mono"><i className="up">{sm.advancers}</i> / <i className="down">{sm.decliners}</i></b>
              <div className="lv-breadth"><i style={{ width: `${(sm.advancers / (sm.advancers + sm.decliners || 1)) * 100}%` }} /></div></div>
            <div className="card"><span>Average move since open</span><b className={`mono ${tone(sm.avg_chg_open)}`}>{pct(sm.avg_chg_open, 2)}</b></div>
            <div className="card"><span>Best right now</span><b>{sm.gainers[0]?.name}</b><small className="up">{pct(sm.gainers[0]?.chg_open, 2)}</small></div>
          </div>

          <div className="lv-two">
            <div className="card lv-g"><h3 className="up"><Rocket size={16} /> Strong right now</h3>
              {note?.buy_now?.length ? note.buy_now.map((x) => (<button key={x.symbol} onClick={() => onPick(x.symbol)}><b>{x.symbol.replace(".NS", "")}</b><span>{x.reason}</span></button>)) : <p className="muted">Nothing stands out yet.</p>}</div>
            <div className="card lv-r"><h3 className="down"><Ban size={16} /> Weak right now</h3>
              {note?.avoid_now?.length ? note.avoid_now.map((x) => (<button key={x.symbol} onClick={() => onPick(x.symbol)}><b>{x.symbol.replace(".NS", "")}</b><span>{x.reason}</span></button>)) : <p className="muted">Nothing stands out yet.</p>}</div>
          </div>

          <div className="card">
            <h3><Zap size={16} /> Every tracked stock at {cp.label}</h3>
            <div className="scroll"><table>
              <thead><tr><th>Stock</th><th>Price</th><th>Since open</th><th>Vs prev. close</th><th>Since last update</th><th>Day range</th><th>Volume</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.symbol} onClick={() => onPick(r.symbol)}>
                  <td><b>{r.name}</b> <span className="mono muted">{r.symbol}</span></td>
                  <td className="mono">{money(r.currency, r.price)}</td>
                  <td className={`mono ${tone(r.chg_open)}`}>{pct(r.chg_open, 2)}</td>
                  <td className={`mono ${tone(r.chg_prev)}`}>{pct(r.chg_prev, 2)}</td>
                  <td className={`mono ${tone(r.chg_last)}`}>{r.chg_last >= 0 ? "▲" : "▼"} {pct(r.chg_last, 2)}</td>
                  <td><div className="lv-range"><i style={{ left: `${Math.max(0, Math.min(100, ((r.price - r.low) / (r.high - r.low || 1)) * 100))}%` }} /></div>
                    <small className="mono muted">{money(r.currency, r.low)} - {money(r.currency, r.high)}</small></td>
                  <td className="mono muted">{Number(r.volume).toLocaleString()}</td>
                </tr>
              ))}</tbody>
            </table></div>
          </div>
        </>
      )}

      <div className="card bp-note"><Radio size={16} /> Updates are built from 5-minute market data (usually delayed up to 15 minutes by the data source) and refresh while this page is open. Notifications only work while the tab stays open. Exchange holidays are not detected, so on a holiday you will see the last trading session. Not financial advice.</div>
    </div>
  );
}
