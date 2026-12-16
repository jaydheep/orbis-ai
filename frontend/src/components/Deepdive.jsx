import { useEffect, useState } from "react";
import { ArrowLeft, AlertTriangle, ShieldAlert, Zap, Newspaper, ArrowUpRight, ArrowDownRight, Download, Activity, Telescope } from "lucide-react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { api } from "../api.js";
import { money, pct, tone } from "../util.js";
import Chart from "./Chart.jsx";
import Gauge from "./Gauge.jsx";
import "../deep.css";

const effectClass = { positive: "bullish", negative: "bearish", neutral: "neutral" };
const effectLabel = { positive: "Pushes UP", negative: "Pushes DOWN", neutral: "Neutral" };
const num = (n) => (n == null ? "-" : Number(n).toLocaleString("en-IN"));

function Today({ t, c }) {
  const lo = t.low, hi = t.high, span = hi - lo || 1;
  const at = (v) => `${Math.max(0, Math.min(100, ((v - lo) / span) * 100))}%`;
  const up = t.change >= 0;
  return (
    <div className="card today">
      <div className="today-head">
        <h3><Activity size={16} /> Latest session ({t.date}{t.is_today ? ", today" : ""})</h3>
        <span className={`badge ${up ? "bullish" : "bearish"}`}>{up ? "Closed higher" : "Closed lower"}</span>
      </div>
      <div className="today-grid">
        <div><span>Opened at</span><b className="mono">{money(c, t.open)}</b></div>
        <div><span>Day high</span><b className="mono up">{money(c, t.high)}</b></div>
        <div><span>Day low</span><b className="mono down">{money(c, t.low)}</b></div>
        <div><span>Closed at</span><b className="mono">{money(c, t.close)}</b></div>
        <div><span>Previous close</span><b className="mono">{money(c, t.prev_close)}</b></div>
        <div><span>Change</span><b className={`mono ${tone(t.change)}`}>{up ? "+" : ""}{money(c, t.change)} ({pct(t.change_pct, 2)})</b></div>
        <div><span>Opening gap</span><b className={`mono ${tone(t.gap_pct)}`}>{pct(t.gap_pct, 2)}</b></div>
        <div><span>Volume vs 20-day avg</span><b className="mono">{num(t.volume)} ({t.volume_ratio ?? "-"}x)</b></div>
      </div>
      <div className="daybar">
        <div className="daybar-track">
          <i className="mk open" style={{ left: at(t.open) }} title="Open" />
          <i className={`mk close ${up ? "g" : "r"}`} style={{ left: at(t.close) }} title="Close" />
        </div>
        <div className="daybar-lbl"><span>Low {money(c, lo)}</span><span>● open  ◆ close</span><span>High {money(c, hi)}</span></div>
      </div>
    </div>
  );
}

function News({ news, ai }) {
  return (
    <div className="card">
      <h3><Newspaper size={16} /> News and how it can move the stock {ai?.sentiment && <span className={`badge ${ai.sentiment === "positive" ? "bullish" : ai.sentiment === "negative" ? "bearish" : "neutral"}`}>{ai.sentiment} sentiment</span>}</h3>
      {news.length === 0 ? (
        <p className="muted">No recent news found for this symbol, so the prediction leans on price action and history.</p>
      ) : (
        <div className="news">
          {news.map((n) => (
            <a key={n.id} className={`news-item ${n.effect || ""}`} href={n.url || undefined} target="_blank" rel="noreferrer">
              <div className="news-top">
                {n.effect && <span className={`badge ${effectClass[n.effect] || "neutral"}`}>{effectLabel[n.effect] || n.effect}</span>}
                <small className="muted">{n.source} · {(n.published || "").slice(0, 10)}</small>
              </div>
              <b>{n.title}</b>
              {n.why && <p>{n.why}</p>}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function DailyTable({ symbol, currency }) {
  const RANGES = [["30D", 30], ["90D", 90], ["1Y", 252], ["5Y", 1260], ["ALL", 0]];
  const PAGE = 30;
  const [days, setDays] = useState(90);
  const [rows, setRows] = useState(null);
  const [page, setPage] = useState(0);
  const [err, setErr] = useState(null);

  useEffect(() => {
    let alive = true;
    setRows(null);
    setErr(null);
    setPage(0);
    api.daily(symbol, days).then((r) => alive && setRows(r.rows)).catch((e) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [symbol, days]);

  const csv = () => {
    const head = "Date,Open,High,Low,Close,Change %,Volume";
    const body = rows.map((r) => [r.d, r.o, r.h, r.l, r.c, r.chg == null ? "" : (r.chg * 100).toFixed(2), r.v].join(","));
    const url = URL.createObjectURL(new Blob([[head, ...body].join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${symbol}-daily.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const pages = rows ? Math.ceil(rows.length / PAGE) : 0;
  const slice = rows ? rows.slice(page * PAGE, page * PAGE + PAGE) : [];

  return (
    <div className="card">
      <div className="chart-head">
        <h3>Day-by-day: open, high, low, close {rows && <small className="muted">({rows.length.toLocaleString()} trading days)</small>}</h3>
        <div className="range">
          {RANGES.map(([k, v]) => <button key={k} className={days === v ? "on" : ""} onClick={() => setDays(v)}>{k}</button>)}
          <button disabled={!rows} onClick={csv} title="Download CSV"><Download size={13} /></button>
        </div>
      </div>
      {err ? <p className="down">{err}</p> : !rows ? <div className="skeleton" style={{ height: 260 }} /> : (
        <>
          <div className="scroll"><table className="daily">
            <thead><tr><th>Date</th><th>Opened</th><th>High</th><th>Low</th><th>Closed</th><th>Change</th><th>Result</th><th>Volume</th></tr></thead>
            <tbody>{slice.map((r) => (
              <tr key={r.d}>
                <td className="mono">{r.d}</td>
                <td className="mono">{money(currency, r.o)}</td>
                <td className="mono up">{money(currency, r.h)}</td>
                <td className="mono down">{money(currency, r.l)}</td>
                <td className="mono"><b>{money(currency, r.c)}</b></td>
                <td className={`mono ${tone(r.chg)}`}>{pct(r.chg, 2)}</td>
                <td>{r.chg == null ? "-" : r.chg >= 0 ? <span className="up"><ArrowUpRight size={14} /> Up</span> : <span className="down"><ArrowDownRight size={14} /> Down</span>}</td>
                <td className="mono muted">{num(r.v)}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <div className="pager">
            <button className="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</button>
            <span className="muted">Page {page + 1} of {pages}</span>
            <button className="ghost" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Older</button>
          </div>
        </>
      )}
    </div>
  );
}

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
      <div className="skeleton" style={{ height: 160 }} />
      <div className="skeleton" style={{ height: 420 }} />
      <p className="muted center">Reading the entire history and latest news for {symbol}, then asking Gemini...</p>
    </div>
  );

  const { ai, stats: s, currency: c, today } = d;
  const outlook = ai?.outlook || (d.score > 15 ? "bullish" : d.score < -15 ? "bearish" : "neutral");
  const pUp = Math.max(0, Math.min(100, Math.round(ai?.probability_up ?? 50 + d.score / 2)));
  const years = Object.entries(s.yearly_returns).map(([y, v]) => ({ y, v: +(v * 100).toFixed(1) }));
  const stat = (k, v, t) => (<div className="stat"><span>{k}</span><b className={t}>{v}</b></div>);

  return (
    <div className="stack fade">
      <button className="ghost" onClick={onBack}><ArrowLeft size={15} /> Back</button>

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

      <div className="card verdict">
        <div className="prob-head">
          <div><span className="muted">Chance it goes UP</span><b className="up mono">{pUp}%</b></div>
          <div className="r"><span className="muted">Chance it goes DOWN</span><b className="down mono">{100 - pUp}%</b></div>
        </div>
        <div className="prob-bar"><i style={{ width: `${pUp}%` }} /></div>
        {ai?.situation_now && (<><h3 className="mt"><Activity size={16} /> Situation right now</h3><p className="summary">{ai.situation_now}</p></>)}
        {ai?.future_scope && (<><h3 className="mt"><Telescope size={16} /> Future scope</h3><p className="summary">{ai.future_scope}</p></>)}
      </div>

      <Today t={today} c={c} />

      <Chart history={d.history} forecast={d.forecast} currency={c} />

      {ai && (
        <div className="cols2">
          <div className="card catalyst up-c"><h3><ArrowUpRight size={16} /> What can push it UP</h3><ul>{ai.catalysts_up?.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
          <div className="card catalyst down-c"><h3><ArrowDownRight size={16} /> What can push it DOWN</h3><ul>{ai.catalysts_down?.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
        </div>
      )}

      <News news={d.news} ai={ai} />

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

      <DailyTable symbol={d.symbol} currency={c} />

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
