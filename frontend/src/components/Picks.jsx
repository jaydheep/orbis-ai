import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Ban, Crown, RefreshCw, ShieldCheck, Target, Wallet, TrendingUp } from "lucide-react";
import { api } from "../api.js";
import { money, pct } from "../util.js";
import "../picks.css";

// Turns a scanner row into a simple trade plan. Entry/stop are rule-of-thumb levels
// derived from the price and the AI's expected move, not extra AI output.
function plan(r) {
  const p = r.price;
  const m = r.expected_move_pct ?? Math.round((r.score / 6) * 10) / 10;
  const conf = Math.round(r.confidence ?? Math.min(90, 40 + Math.abs(r.score) / 2));
  const rsi = r.rsi14 ?? 50;
  const hot = rsi > 70;
  const stopPct = Math.max(4, Math.min(12, Math.abs(m) * 0.5));
  const risk = hot || conf < 55 ? "High" : conf >= 75 && rsi >= 40 ? "Low" : "Medium";
  return {
    ...r, m, conf, hot, risk, stopPct,
    target: p * (1 + m / 100),
    stop: p * (1 - stopPct / 100),
    entryLo: hot ? p * 0.94 : p * 0.985,
    entryHi: hot ? p * 0.975 : p * 1.01,
    rr: m / stopPct,
  };
}

const MEDALS = ["🥇", "🥈", "🥉"];
const COLORS = ["#2dffb0", "#00d4ff", "#7c5cff", "#ffc857", "#ff7ad9"];

function Ring({ v }) {
  return (
    <div className="bp-ring" style={{ background: `conic-gradient(var(--up) ${v * 3.6}deg, rgba(255,255,255,.09) 0)` }}>
      <span>{v}<small>%</small></span>
    </div>
  );
}

function Levels({ p }) {
  return (
    <div className="bp-levels">
      <div><span>{p.hot ? "Wait for dip to" : "Buy zone"}</span><b className="mono">{money(p.currency, p.entryLo)} - {money(p.currency, p.entryHi)}</b></div>
      <div><span><Target size={12} /> Target</span><b className="mono up">{money(p.currency, p.target)}</b></div>
      <div><span><ShieldCheck size={12} /> Stop-loss</span><b className="mono down">{money(p.currency, p.stop)}</b></div>
      <div><span>Reward : Risk</span><b className="mono">{p.rr.toFixed(1)} : 1</b></div>
    </div>
  );
}

export default function Picks({ market, onPick }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [n, setN] = useState(0);
  const [budget, setBudget] = useState(market === "IN" ? 100000 : 1000);

  useEffect(() => {
    let alive = true;
    setData(null);
    setErr(null);
    setBudget(market === "IN" ? 100000 : 1000);
    api.scan(market).then((d) => alive && setData(d)).catch((e) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [market, n]);

  const view = useMemo(() => {
    if (!data) return null;
    const top = data.bullish.map(plan);
    const have = new Set(top.map((t) => t.symbol));
    const watch = data.table.filter((r) => !have.has(r.symbol) && r.score > 15).slice(0, 4).map(plan);
    const avoid = data.bearish.map(plan);
    const sum = top.reduce((a, t) => a + t.conf, 0) || 1;
    const alloc = top.map((t, i) => ({ ...t, w: Math.round((t.conf / sum) * 100), color: COLORS[i % COLORS.length] }));
    return { top, watch, avoid, alloc, avg: top.reduce((a, t) => a + t.m, 0) / (top.length || 1) };
  }, [data]);

  if (err) return (<div className="card err"><AlertTriangle /> {err}<button className="ghost" onClick={() => setN(n + 1)}>Retry</button></div>);

  return (
    <div className="stack fade">
      <section className="hero">
        <span className="pill"><Crown size={13} style={{ verticalAlign: -2 }} /> AI Buy Picks · {market === "IN" ? "India NSE" : "US market"}</span>
        <h1>Stocks worth <span className="grad">buying right now</span></h1>
        <p>Ranked by AI from each stock's full price history. Buy zone, target, stop-loss and how much to put in each, all in one place.</p>
      </section>

      {!view ? (
        <>
          <div className="skeleton" style={{ height: 90 }} />
          <div className="grid3">{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 420 }} />)}</div>
          <p className="muted center">Analysing decades of data and asking Gemini for the best picks...</p>
        </>
      ) : (
        <>
          <div className="bp-sum">
            <div className="card"><span>Top picks</span><b>{view.top.length}</b></div>
            <div className="card"><span>Average expected upside</span><b className="up">{pct(view.avg / 100)}</b></div>
            <div className="card"><span>Best pick</span><b>{view.top[0]?.symbol.replace(".NS", "")}</b></div>
            <div className="card"><span>Source</span><b className={data.ai_used ? "up" : "warnc"}>{data.ai_used ? "Gemini AI" : "Rule-based"}</b></div>
          </div>
          {!data.ai_used && <div className="card warn">Gemini unavailable ({data.ai_error}). Showing rule-based picks instead.</div>}

          <div className="bp-head"><h2><TrendingUp size={18} /> Top 3 to buy</h2>
            <button className="ghost" onClick={() => setN(n + 1)}><RefreshCw size={14} /> Refresh</button></div>
          <div className="grid3">
            {view.top.slice(0, 3).map((p, i) => (
              <div key={p.symbol} className={`bp-card rank${i}`}>
                <div className="bp-rank">{MEDALS[i]}<span>#{i + 1}</span></div>
                <div className="bp-top">
                  <div><h3>{p.name}</h3><span className="mono muted">{p.symbol} · {money(p.currency, p.price)}</span></div>
                  <Ring v={p.conf} />
                </div>
                <div className="bp-up"><b className="mono">{p.m > 0 ? "+" : ""}{p.m}%</b><span>expected in 3-6 months</span></div>
                <Levels p={p} />
                <div className="bp-meta">
                  <span className={`risk ${p.risk}`}>{p.risk} risk</span>
                  {p.hot && <span className="risk High">Overbought: wait for a dip</span>}
                </div>
                <p className="bp-why">{p.reason}</p>
                <button className="bp-btn" onClick={() => onPick(p.symbol)}>Full analysis →</button>
              </div>
            ))}
          </div>

          {view.top.length > 3 && (
            <div className="bp-rows">
              {view.top.slice(3).map((p, i) => (
                <div key={p.symbol} className="bp-row card">
                  <div className="bp-n">#{i + 4}</div>
                  <div className="bp-rname"><b>{p.name}</b><span className="mono muted">{p.symbol} · {money(p.currency, p.price)}</span></div>
                  <div className="bp-rmove mono up">{p.m > 0 ? "+" : ""}{p.m}%</div>
                  <Levels p={p} />
                  <div><span className={`risk ${p.risk}`}>{p.risk} risk</span><small className="muted"> Conf. {p.conf}%</small></div>
                  <p className="bp-why">{p.reason}</p>
                  <button className="ghost" onClick={() => onPick(p.symbol)}>Analysis →</button>
                </div>
              ))}
            </div>
          )}

          <div className="card bp-alloc">
            <div className="bp-head"><h2><Wallet size={18} /> How to split your money</h2>
              <label className="bp-budget">Budget {market === "IN" ? "₹" : "$"}
                <input type="number" min="0" value={budget} onChange={(e) => setBudget(Math.max(0, +e.target.value || 0))} />
              </label></div>
            <div className="bp-stack">{view.alloc.map((a) => <i key={a.symbol} style={{ width: `${a.w}%`, background: a.color }} title={a.name} />)}</div>
            <div className="scroll"><table>
              <thead><tr><th>Stock</th><th>Share</th><th>Amount</th><th>Approx. shares</th></tr></thead>
              <tbody>{view.alloc.map((a) => {
                const amt = (budget * a.w) / 100;
                return (<tr key={a.symbol} onClick={() => onPick(a.symbol)}>
                  <td><span className="dot" style={{ background: a.color }} /> <b>{a.name}</b></td>
                  <td className="mono">{a.w}%</td>
                  <td className="mono">{money(a.currency, amt)}</td>
                  <td className="mono">{Math.floor(amt / a.price)}</td>
                </tr>);
              })}</tbody>
            </table></div>
            <small className="muted">Weighted by AI confidence. Spreading across several stocks lowers the damage if one of them goes wrong.</small>
          </div>

          {view.watch.length > 0 && (
            <>
              <div className="bp-head"><h2>👀 Also worth watching</h2></div>
              <div className="bp-watch">
                {view.watch.map((p) => (
                  <button key={p.symbol} className="pick bull" onClick={() => onPick(p.symbol)}>
                    <div className="pick-top"><div><b>{p.name}</b><span className="mono muted">{p.symbol}</span></div><div className="pick-move mono">{money(p.currency, p.price)}</div></div>
                    <small className="muted">Technical score {p.score} · 1Y {pct(p.ret_1y)}</small>
                    <p>Good trend, but not in the AI's top 5. Buy zone {money(p.currency, p.entryLo)} - {money(p.currency, p.entryHi)}.</p>
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="bp-head"><h2 className="down"><Ban size={18} /> Avoid for now</h2></div>
          <div className="bp-avoid">
            {view.avoid.map((p) => (
              <button key={p.symbol} className="pick bear" onClick={() => onPick(p.symbol)}>
                <div className="pick-top"><div><b>{p.name}</b><span className="mono muted">{p.symbol}</span></div><div className="pick-move mono">{p.m}%</div></div>
                <p>{p.reason}</p>
              </button>
            ))}
          </div>

          <div className="card bp-note">
            <AlertTriangle size={16} /> Buy zone, target and stop-loss are rule-of-thumb levels calculated from the current price and the AI's expected move. They are a starting point, not a guarantee. Never invest money you cannot afford to lose, and check with a SEBI-registered advisor for real decisions.
          </div>
        </>
      )}
    </div>
  );
}
