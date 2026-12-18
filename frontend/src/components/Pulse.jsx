import { useEffect, useState } from "react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Flame, Globe, RefreshCw, Zap } from "lucide-react";
import { api } from "../api.js";
import { pct, tone } from "../util.js";
import "../pulse.css";

const age = (m) => (m == null ? "" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`);
const short = (s) => s.replace(".NS", "");

export default function Pulse({ market, researchAt, onRefresh, refreshing }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    let alive = true;
    setD(null); setErr(null);
    const load = () => api.pulse(market).then((r) => alive && setD(r)).catch((e) => alive && setErr(e.message));
    load();
    const t = setInterval(load, 300000); // look for new headlines every 5 minutes while the page is open
    return () => { alive = false; clearInterval(t); };
  }, [market]);

  if (err && !d) return <div className="card pl-err"><AlertTriangle size={15} /> Macro radar unavailable: {err}</div>;
  if (!d) return <div className="skeleton" style={{ height: 150 }} />;

  const a = d.assessment;
  const stale = d.breaking && d.breaking_since && researchAt && Date.parse(researchAt) < Date.parse(d.breaking_since);
  const flagged = d.headlines.filter((h) => h.flag);

  return (
    <section className="pl">
      {d.breaking && (
        <div className={`pl-alert ${a?.alert === "high" ? "high" : ""}`}>
          <Flame size={18} />
          <div>
            <b>Market-moving news detected</b>
            <p>{a?.summary || `${flagged.length} headline(s) mention war, oil, gold, rates or similar drivers in the last 6 hours.`}</p>
            {stale && <small>Your buy research was done before this news.</small>}
          </div>
          {stale && (<button className="pl-btn" disabled={refreshing} onClick={onRefresh}><RefreshCw size={14} className={refreshing ? "spin" : ""} /> {refreshing ? "Re-researching..." : "Re-research now"}</button>)}
        </div>
      )}

      <div className="pl-head"><h3><Globe size={16} /> Macro radar</h3>{a?.mood && <span className={`badge ${a.mood === "Risk-on" ? "bullish" : a.mood === "Risk-off" ? "bearish" : "neutral"}`}>{a.mood}</span>}<small className="muted">Updates every 5 minutes</small></div>
      <div className="pl-tiles">
        {d.tiles.map((t) => (
          <div key={t.symbol} className="pl-tile">
            <span>{t.label}</span>
            <b className="mono">{t.unit}{Number(t.price).toLocaleString()}</b>
            <small className={`mono ${tone(t.chg)}`}>{t.chg >= 0 ? "▲" : "▼"} {pct(t.chg, 2)}</small>
          </div>
        ))}
      </div>

      {a?.impacts?.length > 0 && (
        <div className="pl-impacts">
          {a.impacts.map((im, k) => (
            <div key={k} className="pl-imp">
              <div className="pl-it"><Zap size={14} /> <b>{im.trigger}</b><small className="muted">{im.confidence}% sure</small></div>
              <p>{im.effect}</p>
              <div className="pl-chips">
                {im.up?.map((s) => <span key={s} className="u"><ArrowUpRight size={12} />{short(s)}</span>)}
                {im.down?.map((s) => <span key={s} className="d"><ArrowDownRight size={12} />{short(s)}</span>)}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="pl-news">
        {d.headlines.slice(0, 8).map((h, k) => (
          <a key={k} href={h.url || undefined} target="_blank" rel="noreferrer" className={h.flag ? "flag" : ""}>
            <small className="muted">{h.source} · {age(h.age_min)}{h.flag && <em> · market-moving</em>}</small>
            <b>{h.title}</b>
          </a>
        ))}
      </div>
    </section>
  );
}
