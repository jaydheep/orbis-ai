import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceArea, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import {
  AlertTriangle, ArrowRight, Ban, Compass, Database, Flame, Gauge, Rocket, ShieldCheck, Sparkles, Target, Timer, TrendingUp, Zap, Scale, Info, RefreshCw,
} from "lucide-react";
import { api } from "../api.js";
import { pct, tone } from "../util.js";
import "../radar.css";

const CLS = { "India stocks": "#ffb347", "US stocks": "#00d4ff", Indices: "#9b8bff", Commodities: "#ffc857", Crypto: "#ff7ad9", Sectors: "#2dffb0" };
const TABS = [["fast", "Fast lane", Rocket, "Highest speed with an uptrend. Fast, and risky."], ["smart", "Smart fast", Scale, "Best odds of gain versus loss."], ["steady", "Steady", ShieldCheck, "Lower risk, rising trend."], ["avoid", "Avoid now", Ban, "Falling and volatile."]];
const MIX = ["#2dffb0", "#00d4ff", "#ff9a3d", "#9b8bff"];
const RISK = { Low: "low", Medium: "med", High: "high", "Very high": "vhigh" };
const tip = { background: "rgba(10,12,28,.94)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 12 };
const pc = (v) => (v == null ? "-" : `${Math.round(v * 100)}%`);
const riskLabel = (r) => (r >= 75 ? "Very high" : r >= 55 ? "High" : r >= 35 ? "Medium" : "Low");

function Dot(props) {
  const { cx, cy, payload } = props;
  return <circle cx={cx} cy={cy} r={6} fill={CLS[payload.cls] || "#fff"} fillOpacity={0.85} stroke="#05060f" strokeWidth={1.5} style={{ cursor: "pointer" }} />;
}
function ScatterTip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (<div className="rd-tip"><b>{p.name}</b><span>{p.cls}</span><span>Speed {p.speed} · Risk {p.risk}</span><span className={tone(p.chg_1m)}>1M {pct(p.chg_1m, 1)} · 3M {pct(p.chg_3m, 1)}</span><span>Chance of +10% in 3 mo: {pc(p.p_up10)}</span></div>);
}

export default function Radar({ onPick }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [tab, setTab] = useState("fast");
  const [per, setPer] = useState("chg_1m");
  const [n, setN] = useState(0);

  useEffect(() => {
    let alive = true;
    setErr(null);
    api.radar().then((r) => alive && setD(r)).catch((e) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [n]);

  const by = useMemo(() => Object.fromEntries((d?.items || []).map((x) => [x.symbol, x])), [d]);
  const pts = useMemo(() => (d?.items || []).map((x) => ({ ...x, x: x.risk, y: x.speed })), [d]);

  if (err && !d) return (<div className="card err"><AlertTriangle /> {err}<button className="ghost" onClick={() => setN(n + 1)}>Retry</button></div>);
  if (!d) return (<div className="stack"><div className="skeleton" style={{ height: 140 }} /><div className="skeleton" style={{ height: 360 }} /><p className="muted center">Scanning 50+ assets, simulating thousands of outcomes... first load takes 15-30 seconds.</p></div>);

  const ai = d.ai;
  const rows = (d.buckets[tab] || []).map((s) => by[s]).filter(Boolean);
  const cls = [...d.classes].sort((a, b) => (b[per] ?? -9) - (a[per] ?? -9));
  const T = TABS.find((t) => t[0] === tab);

  return (
    <div className="stack fade">
      <section className="hero">
        <span className="pill"><Compass size={13} style={{ verticalAlign: -2 }} /> Invest Now · cross-asset radar</span>
        <h1>Where can money grow <span className="grad">fastest, and at what risk?</span></h1>
        <p>Stocks, indices, gold, crypto and sectors ranked by speed and risk together, with simulated odds from each asset's own history.</p>
      </section>

      <div className="rd-honest"><Info size={16} /> <span><b>Fast money has a price.</b> The assets that can rise quickest can also fall quickest. This screen ranks speed and risk together and never promises returns.</span></div>

      {ai ? (
        <div className={`card rd-ai ${ai.regime}`}>
          <div className="rd-aih"><span className={`badge ${ai.regime === "Risk-on" ? "bullish" : ai.regime === "Risk-off" ? "bearish" : "neutral"}`}>{ai.regime}</span><span className="muted"><Sparkles size={13} style={{ verticalAlign: -2 }} /> AI strategist · reads the numbers, macro moves and headlines</span><button className="ghost" onClick={() => { localStorage.removeItem("so:radar:v1"); setD(null); setN(n + 1); }}><RefreshCw size={13} /> Reload</button></div>
          <h2>{ai.headline}</h2>
          <p className="rd-sum">{ai.regime_reason}</p>

          <h3 className="rd-h"><Flame size={15} /> Top ideas right now</h3>
          <div className="rd-ideas">
            {ai.top_ideas?.map((t, i) => {
              const x = by[t.symbol];
              if (!x) return null;
              return (
                <button key={i} className="rd-idea" onClick={() => onPick(t.symbol)} style={{ "--c": CLS[x.cls] }}>
                  <div className="rd-it"><span className="rd-n">#{i + 1}</span><b>{x.name}</b><span className="rd-cls">{x.cls}</span></div>
                  <div className="rd-chips"><span className="sp"><Zap size={12} /> {t.speed}</span><span className={`rk ${RISK[t.risk] || "med"}`}><Gauge size={12} /> {t.risk} risk</span><span>Max {t.size_pct}% of portfolio</span></div>
                  <p>{t.why}</p>
                  <div className="rd-ee"><div><small>Entry</small><span>{t.entry}</span></div><div><small>Exit</small><span>{t.exit}</span></div></div>
                  <div className="rd-odds mono"><span className="up">+10% chance {pc(x.p_up10)}</span><span className="down">−10% chance {pc(x.p_dn10)}</span></div>
                </button>
              );
            })}
          </div>

          <div className="rd-two">
            <div className="rd-box">
              <h4><Target size={14} /> Suggested portfolio mix</h4>
              <div className="rd-mix">{ai.portfolio_mix?.map((m, i) => <i key={i} style={{ width: `${m.pct}%`, background: MIX[i % 4] }} title={`${m.bucket} ${m.pct}%`} />)}</div>
              {ai.portfolio_mix?.map((m, i) => (<div key={i} className="rd-ml"><span><i style={{ background: MIX[i % 4] }} />{m.bucket}</span><b className="mono">{m.pct}%</b><small>{m.why}</small></div>))}
            </div>
            <div className="rd-box">
              <h4><ShieldCheck size={14} /> Discipline rules</h4>
              <ul>{ai.rules?.map((r, i) => <li key={i}>{r}</li>)}</ul>
              {ai.avoid?.length > 0 && (<><h4 style={{ marginTop: 14 }}><Ban size={14} /> Avoid for now</h4>{ai.avoid.map((a, i) => (<p key={i} className="rd-av"><b>{by[a.symbol]?.name || a.symbol}</b>: {a.why}</p>))}</>)}
            </div>
          </div>

          {ai.scenarios?.length > 0 && (
            <div><h3 className="rd-h"><Zap size={15} /> If this happens...</h3>
              <div className="rd-scen">{ai.scenarios.map((s, i) => (<div key={i}><b>If: {s.if}</b><p><ArrowRight size={13} style={{ verticalAlign: -2 }} /> {s.then}</p></div>))}</div></div>
          )}
          <p className="rd-note"><AlertTriangle size={14} /> {ai.honest_note}</p>
        </div>
      ) : (
        <div className="card warn">The AI strategist is unavailable right now (free Gemini quota). The numbers, charts and leaderboards below still work.</div>
      )}

      <div className="card">
        <div className="rd-th"><h3><TrendingUp size={16} /> Where money is flowing (asset classes)</h3>
          <div className="range"><button className={per === "chg_1m" ? "on" : ""} onClick={() => setPer("chg_1m")}>1 month</button><button className={per === "chg_3m" ? "on" : ""} onClick={() => setPer("chg_3m")}>3 months</button></div></div>
        <div style={{ height: 250 }}><ResponsiveContainer><BarChart data={cls.map((c) => ({ n: c.cls, v: +((c[per] || 0) * 100).toFixed(1) }))} layout="vertical" margin={{ left: 10, right: 20 }}>
          <CartesianGrid stroke="rgba(255,255,255,.05)" horizontal={false} />
          <XAxis type="number" stroke="#6b7194" tickFormatter={(v) => `${v}%`} />
          <YAxis type="category" dataKey="n" stroke="#9aa0c3" width={96} tickLine={false} />
          <Tooltip cursor={{ fill: "rgba(255,255,255,.04)" }} formatter={(v) => `${v}%`} contentStyle={tip} />
          <Bar dataKey="v" radius={[0, 6, 6, 0]}>{cls.map((c) => <Cell key={c.cls} fill={(c[per] || 0) >= 0 ? "#2dffb0" : "#ff4d7a"} />)}</Bar>
        </BarChart></ResponsiveContainer></div>
        <p className="muted rd-fn">Average move of the assets tracked in each class. The leading class is where momentum is strongest right now.</p>
      </div>

      <div className="card">
        <h3><Gauge size={16} /> Speed vs risk map (tap a dot)</h3>
        <div style={{ height: 360 }}>
          <ResponsiveContainer>
            <ScatterChart margin={{ top: 10, right: 16, bottom: 22, left: 0 }}>
              <CartesianGrid stroke="rgba(255,255,255,.05)" />
              <ReferenceArea x1={0} x2={45} y1={60} y2={100} fill="#2dffb0" fillOpacity={0.08} label={{ value: "Fast and safer", fill: "#2dffb0", fontSize: 12, position: "insideTopLeft" }} />
              <ReferenceArea x1={65} x2={100} y1={60} y2={100} fill="#ff4d7a" fillOpacity={0.06} label={{ value: "Fast but dangerous", fill: "#ff7a9a", fontSize: 12, position: "insideTopRight" }} />
              <XAxis type="number" dataKey="x" name="Risk" domain={[0, 100]} stroke="#6b7194" tickLine={false} label={{ value: "Risk →", position: "insideBottomRight", offset: -4, fill: "#9aa0c3", fontSize: 12 }} />
              <YAxis type="number" dataKey="y" name="Speed" domain={[0, 100]} stroke="#6b7194" tickLine={false} width={34} label={{ value: "Speed ↑", angle: -90, position: "insideLeft", fill: "#9aa0c3", fontSize: 12 }} />
              <ZAxis range={[70, 70]} />
              <Tooltip content={<ScatterTip />} cursor={{ strokeDasharray: "3 3" }} />
              <Scatter data={pts} shape={<Dot />} onClick={(p) => { const s = p?.symbol || p?.payload?.symbol; if (s) onPick(s); }} isAnimationActive={false} />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
        <div className="rd-leg">{Object.entries(CLS).map(([k, c]) => <span key={k}><i style={{ background: c }} />{k}</span>)}</div>
      </div>

      <div className="card">
        <div className="rd-tabs">{TABS.map(([k, l, Icon]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}><Icon size={14} /> {l} <small>{d.buckets[k].length}</small></button>)}</div>
        <p className="muted rd-fn" style={{ margin: "10px 0 12px" }}>{T[3]}</p>
        {rows.length === 0 ? <p className="muted">Nothing qualifies in this group right now.</p> : (
          <div className="scroll"><table className="rd-t">
            <thead><tr><th>Asset</th><th>1M</th><th>3M</th><th>Chance +10% (3M)</th><th>Chance −10% (3M)</th><th><Timer size={12} style={{ verticalAlign: -2 }} /> Days to +10%</th><th>Risk</th><th>Trend</th></tr></thead>
            <tbody>{rows.map((x) => (
              <tr key={x.symbol} onClick={() => onPick(x.symbol)}>
                <td><b>{x.name}</b> <span className="rd-cls" style={{ color: CLS[x.cls] }}>{x.cls}</span></td>
                <td className={`mono ${tone(x.chg_1m)}`}>{pct(x.chg_1m, 1)}</td>
                <td className={`mono ${tone(x.chg_3m)}`}>{pct(x.chg_3m, 1)}</td>
                <td className="mono up">{pc(x.p_up10)}</td><td className="mono down">{pc(x.p_dn10)}</td>
                <td className="mono">{x.days_up10 ? `~${x.days_up10}` : "-"}</td>
                <td><span className={`rk ${RISK[riskLabel(x.risk)]}`}>{riskLabel(x.risk)}</span></td>
                <td>{x.trend_up ? <span className="up">▲ up</span> : <span className="down">▼ down</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <p className="muted rd-fn">Chances come from 3,000 simulated 3-month paths built from each asset's own past daily moves (with half of the past drift removed so it is not too rosy). "Days to +10%" is the median in its history. These are estimates, not predictions.</p>
      </div>

      <div className="card rd-src">
        <h3><Database size={16} /> Data and AI connections</h3>
        <div className="rd-srcs">
          <div className="ok"><i />Yahoo Finance prices<small>{d.loaded} of {d.total} assets loaded</small></div>
          <div className={d.headlines_used ? "ok" : "off"}><i />Google News headlines<small>{d.headlines_used || 0} macro headlines used</small></div>
          <div className={ai ? "ok" : "off"}><i />Gemini strategist<small>{ai ? "Connected" : "Quota used or unavailable"}</small></div>
          <div className="ok"><i />Monte Carlo engine<small>3,000 paths per asset</small></div>
        </div>
      </div>

      <div className="card bp-note"><AlertTriangle size={16} /> Educational tool. Speed scores and simulated odds describe the past behaviour of each asset and can fail badly in new conditions (news shocks, crashes). Crypto and small caps can lose most of their value. Never invest money you cannot afford to lose, and spread it across assets.</div>
    </div>
  );
}
