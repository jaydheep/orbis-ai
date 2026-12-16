import { useEffect, useState } from "react";
import { ArrowLeft, AlertTriangle, ShieldAlert, Zap } from "lucide-react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { api } from "../api.js";
import { money, pct, tone } from "../util.js";
import Chart from "./Chart.jsx";
import Gauge from "./Gauge.jsx";

export default function Deepdive({ symbol, onBack }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    let alive = true;
    setD(null);
    setErr(null);
    api.analyze(symbol).then((r) => alive && setD(r)).catch((e) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [symbol]);

  if (err) return (<div className="card err"><AlertTriangle /> {err}<button className="ghost" onClick={onBack}>Back</button></div>);
  if (!d) return (
    <div className="stack">
      <div className="skeleton" style={{ height: 90 }} />
      <div className="skeleton" style={{ height: 420 }} />
      <p className="muted center">Reading the entire history of {symbol} and asking Gemini...</p>
    </div>
  );

  const { ai, stats: s, currency: c } = d;
  const outlook = ai?.outlook || (d.score > 15 ? "bullish" : d.score < -15 ? "bearish" : "neutral");
  const years = Object.entries(s.yearly_returns).map(([y, v]) => ({ y, v: +(v * 100).toFixed(1) }));
  const stat = (k, v, t) => (<div className="stat"><span>{k}</span><b className={t}>{v}</b></div>);

  return (
    <div className="stack fade">
      <button className="ghost" onClick={onBack}><ArrowLeft size={15} /> Scanner</button>

      <div className="card head">
        <div>
          <h1>{d.name}</h1>
          <span className="mono muted">{d.symbol} · {s.years_of_history} years of data since {s.first_date}</span>
        </div>
        <div className="price">
          <b className="mono">{money(c, d.price)}</b>
          <span className={`badge ${outlook}`}>{outlook}</span>
        </div>
      </div>

      <Chart history={d.history} forecast={d.forecast} currency={c} />

      <div className="cols">
        <div className="card ai">
          <div className="ai-top">
            <Gauge score={d.score} />
            <div>
              <h3><Zap size={16} /> Gemini verdict</h3>
              {ai ? (
                <>
                  <div className="kv"><span>Confidence</span><b>{ai.confidence}%</b></div>
                  <div className="kv"><span>Horizon</span><b>{ai.horizon}</b></div>
                  <div className="kv"><span>Target range</span><b className="mono">{money(c, ai.target_low)} - {money(c, ai.target_high)}</b></div>
                  <div className="kv"><span>Entry zone</span><b>{ai.entry_zone}</b></div>
                </>
              ) : (<p className="muted">AI unavailable ({d.ai_error}). Showing the rule-based technical score.</p>)}
            </div>
          </div>
          {ai && (<>
            <p className="summary">{ai.summary}</p>
            <p className="muted"><b>History says:</b> {ai.history_insight}</p>
            <div className="lists">
              <ul className="drivers">{ai.drivers?.map((x, i) => <li key={i}>{x}</li>)}</ul>
              <ul className="risks">{ai.risks?.map((x, i) => <li key={i}><ShieldAlert size={13} /> {x}</li>)}</ul>
            </div>
          </>)}
        </div>

        <div className="card">
          <h3>Key stats</h3>
          <div className="stats">
            {stat("CAGR (all time)", pct(s.cagr), tone(s.cagr))}
            {stat("1 month", pct(s.ret_1m), tone(s.ret_1m))}
            {stat("3 months", pct(s.ret_3m), tone(s.ret_3m))}
            {stat("1 year", pct(s.ret_1y), tone(s.ret_1y))}
            {stat("5 years", pct(s.ret_5y), tone(s.ret_5y))}
            {stat("Volatility", pct(s.volatility, 0))}
            {stat("Max drawdown", pct(s.max_drawdown, 0), "down")}
            {stat("RSI (14)", s.rsi14)}
            {stat("vs 200-day avg", s.sma200 ? pct(s.price / s.sma200 - 1) : "-", tone(s.sma200 ? s.price - s.sma200 : null))}
            {stat("From all-time high", pct(s.pct_from_ath), tone(s.pct_from_ath))}
          </div>
        </div>
      </div>

      <div className="card">
        <h3>Year-by-year returns</h3>
        <div style={{ height: 180 }}>
          <ResponsiveContainer>
            <BarChart data={years}>
              <XAxis dataKey="y" stroke="#6b7194" tickLine={false} />
              <Tooltip cursor={{ fill: "rgba(255,255,255,.04)" }} formatter={(v) => `${v}%`} contentStyle={{ background: "rgba(10,12,28,.92)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 12 }} />
              <Bar dataKey="v" radius={[6, 6, 0, 0]}>
                {years.map((r, i) => <Cell key={i} fill={r.v >= 0 ? "#2dffb0" : "#ff4d7a"} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
