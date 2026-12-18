import { useEffect, useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CalendarDays, Clock, Gem, History, Info, Newspaper, RefreshCw, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { api } from "../api.js";
import { pct, tone } from "../util.js";
import "../metals.css";

const OZ = 31.1035;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const META = {
  gold: { icon: "🥇", color: "#ffc857", units: [["1 g", 1], ["8 g (sovereign)", 8], ["10 g", 10]], def: 10 },
  silver: { icon: "🥈", color: "#cfd6ff", units: [["1 g", 1], ["100 g", 100], ["1 kg", 1000]], def: 1000 },
  platinum: { icon: "⚪", color: "#9be7ff", units: [["1 g", 1], ["10 g", 10]], def: 10 },
  palladium: { icon: "🔘", color: "#c0a8ff", units: [["1 g", 1], ["10 g", 10]], def: 10 },
  copper: { icon: "🟠", color: "#ff9a3d", units: [], def: 1 },
};
const RANGES = [["1M", "1m"], ["3M", "3m"], ["6M", "6m"], ["1Y", "1y"], ["5Y", "5y"], ["MAX", "max"]];
const PERIODS = [["1D", "1d"], ["1W", "1w"], ["1M", "1m"], ["3M", "3m"], ["6M", "6m"], ["1Y", "1y"], ["3Y", "3y"], ["5Y", "5y"]];
const fmtD = (s) => (s ? new Date(`${s}T00:00:00`).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : "-");
const tip = { background: "rgba(10,12,28,.94)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 12 };

function Spark({ d, color }) {
  if (!d || d.length < 2) return null;
  const v = d.filter((x) => x != null);
  const mn = Math.min(...v), mx = Math.max(...v), w = 140, h = 40;
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * w},${h - 3 - ((x - mn) / (mx - mn || 1)) * (h - 6)}`).join(" ");
  return (<svg viewBox={`0 0 ${w} ${h}`} className="mt-spark"><polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" /></svg>);
}

export default function Metals({ market }) {
  const [ov, setOv] = useState(null);
  const [err, setErr] = useState(null);
  const [sel, setSel] = useState("gold");
  const [range, setRange] = useState("1y");
  const [det, setDet] = useState(null);
  const [derr, setDerr] = useState(null);
  const [ccy, setCcy] = useState(market === "IN" ? "inr" : "usd");
  const [prem, setPrem] = useState(0);
  const [unit, setUnit] = useState(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => setCcy(market === "IN" ? "inr" : "usd"), [market]);

  useEffect(() => {
    let alive = true;
    const load = () => api.metals().then((r) => alive && (setOv(r), setErr(null))).catch((e) => alive && setErr(e.message));
    load();
    const t = setInterval(load, 120000); // rates refresh every 2 minutes while this page is open
    const c = setInterval(() => setNow(Date.now()), 1000);
    return () => { alive = false; clearInterval(t); clearInterval(c); };
  }, []);

  useEffect(() => {
    let alive = true;
    setDet(null); setDerr(null);
    api.metal(sel, range).then((r) => alive && setDet(r)).catch((e) => alive && setDerr(e.message));
    return () => { alive = false; };
  }, [sel, range]);

  useEffect(() => setUnit(META[sel].def), [sel]);

  const fx = ov?.usdinr;
  const isOz = sel !== "copper";
  const inr = ccy === "inr" && fx;
  const perG = (usdOz) => (usdOz / OZ) * fx * (1 + prem / 100);
  const rs = (v) => `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: v >= 1000 ? 0 : 2 })}`;
  const usd = (v, d = 2) => `$${Number(v).toLocaleString("en-US", { maximumFractionDigits: d })}`;
  const show = (m, usdOz, grams = 1) => (m.key === "copper" ? `${usd(usdOz)}/lb` : inr ? rs(perG(usdOz) * grams) : `${usd(usdOz)}/oz`);

  const chart = useMemo(() => {
    if (!det) return [];
    return det.series.map((p) => ({ d: p.d, v: inr && isOz ? (p.g == null ? null : p.g * (unit || 1) * (1 + prem / 100)) : p.c }));
  }, [det, inr, unit, prem, isOz]);

  if (err && !ov) return (<div className="card err"><AlertTriangle /> {err}<button className="ghost" onClick={() => location.reload()}>Retry</button></div>);
  if (!ov) return (<div className="stack"><div className="skeleton" style={{ height: 130 }} /><div className="skeleton" style={{ height: 300 }} /><p className="muted center">Fetching the latest gold and silver rates...</p></div>);

  const gold = ov.metals.find((m) => m.key === "gold");
  const selM = ov.metals.find((m) => m.key === sel);
  const lastTs = gold?.last_ts ? new Date(gold.last_ts) : null;
  const stale = lastTs && now - lastTs.getTime() > 3 * 3600 * 1000;
  const st = det?.stats;
  const ai = ov.ai;
  const uLabel = META[sel].units.find((u) => u[1] === unit)?.[0] || "";
  const money = (v) => (inr && isOz ? rs(v) : usd(v));

  return (
    <div className="stack fade">
      <section className="hero">
        <span className="pill"><Gem size={13} style={{ verticalAlign: -2 }} /> Gold · Silver · Precious metals</span>
        <h1>Latest metal rates, <span className="grad">and how they moved</span></h1>
        <p>Live rates, full history, when they rose and fell, and what is driving them.</p>
      </section>

      <div className="card mt-bar">
        <span className={`mt-live ${stale ? "off" : "on"}`}><i />{stale ? "Market closed" : "Live"}</span>
        <span className="muted"><Clock size={13} style={{ verticalAlign: -2 }} /> Last trade {lastTs ? lastTs.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "-"} · refreshes every 2 min · data can be ~15 min delayed</span>
        <div className="seg">
          <button className={ccy === "inr" ? "on" : ""} onClick={() => setCcy("inr")}>₹ India</button>
          <button className={ccy === "usd" ? "on" : ""} onClick={() => setCcy("usd")}>$ International</button>
        </div>
        {ccy === "inr" && (<label className="mt-prem">Local premium %<input type="number" step="0.5" value={prem} onChange={(e) => setPrem(+e.target.value || 0)} /></label>)}
      </div>
      {ccy === "inr" && <div className="mt-note"><Info size={14} /> India rates here are the international price converted at ₹{fx}/$ (no duty, GST or making charges). Your jeweller's rate is usually higher, so set the Local premium % until it matches your jeweller.</div>}

      <div className="mt-cards">
        {ov.metals.map((m) => {
          const col = META[m.key].color;
          return (
            <button key={m.key} className={`mt-card ${sel === m.key ? "sel" : ""}`} style={{ "--c": col }} onClick={() => setSel(m.key)}>
              <div className="mt-ct"><span className="mt-ic">{META[m.key].icon}</span><b>{m.label}</b><small className="muted">{ccy === "inr" && m.key !== "copper" ? "per gram" : m.unit}</small></div>
              <div className="mt-px mono">{ccy === "inr" && m.key !== "copper" ? rs(perG(m.price)) : m.key === "copper" ? `${usd(m.price)}` : usd(m.price)}</div>
              <div className={`mt-ch mono ${tone(m.chg_1d)}`}>{m.chg_1d >= 0 ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />} {pct(m.chg_1d, 2)} today</div>
              <Spark d={m.spark} color={col} />
              <div className="mt-chips">
                <span className={tone(m.chg_1w)}>1W {pct(m.chg_1w, 1)}</span><span className={tone(m.chg_1m)}>1M {pct(m.chg_1m, 1)}</span><span className={tone(m.chg_1y)}>1Y {pct(m.chg_1y, 1)}</span>
              </div>
            </button>
          );
        })}
      </div>

      {gold && inr && (
        <div className="card">
          <h3><Gem size={16} /> Gold rate card ({"₹"}, incl. your premium)</h3>
          <div className="scroll"><table className="mt-rate">
            <thead><tr><th>Purity</th><th>1 gram</th><th>8 grams (1 sovereign)</th><th>10 grams</th><th>100 grams</th></tr></thead>
            <tbody>{[["24K (99.9%)", 1], ["22K (91.6%)", 0.9167], ["18K (75%)", 0.75]].map(([n, f]) => (
              <tr key={n}><td><b>{n}</b></td>{[1, 8, 10, 100].map((g) => <td key={g} className="mono">{rs(perG(gold.price) * f * g)}</td>)}</tr>
            ))}</tbody>
          </table></div>
          {ov.metals.find((m) => m.key === "silver") && (() => { const s = ov.metals.find((m) => m.key === "silver"); return (<p className="mt-sil">🥈 Silver: <b className="mono">{rs(perG(s.price))}</b> per gram · <b className="mono">{rs(perG(s.price) * 100)}</b> per 100 g · <b className="mono">{rs(perG(s.price) * 1000)}</b> per kg</p>); })()}
        </div>
      )}

      {ai && (
        <div className={`card mt-ai ${ai.mood}`}>
          <div className="mt-aih"><span className={`badge ${ai.mood === "Bullish" ? "bullish" : ai.mood === "Bearish" ? "bearish" : "neutral"}`}>{ai.mood}</span><h3><Sparkles size={16} /> Why gold and silver are moving</h3></div>
          <p className="mt-sum">{ai.summary}</p>
          <div className="mt-drv">{ai.drivers?.map((d, i) => (<div key={i} className={d.effect}><b>{d.effect === "up" ? <TrendingUp size={14} /> : d.effect === "down" ? <TrendingDown size={14} /> : null} {d.factor}</b><p>{d.detail}</p></div>))}</div>
          <div className="mt-out">
            <div><h4>Next week</h4><p>{ai.outlook_week}</p></div>
            <div><h4>Next month</h4><p>{ai.outlook_month}</p></div>
            <div><h4>Watch next</h4><ul>{ai.watch?.map((w, i) => <li key={i}>{w}</li>)}</ul></div>
          </div>
          {ov.gold_silver_ratio && <p className="mt-ratio">Gold / silver ratio <b className="mono">{ov.gold_silver_ratio}</b>. {ai.ratio_note}</p>}
          {ai.india_note && <p className="mt-ind">🇮🇳 {ai.india_note}</p>}
        </div>
      )}

      <div className="card mt-detail" style={{ "--c": META[sel].color }}>
        <div className="chart-head">
          <h3>{META[sel].icon} {selM?.label} price history {isOz && inr ? `(₹ per ${uLabel})` : isOz ? "($ per oz)" : "($ per lb)"}</h3>
          <div className="range">
            {RANGES.map(([l, v]) => <button key={v} className={range === v ? "on" : ""} onClick={() => setRange(v)}>{l}</button>)}
          </div>
        </div>
        {inr && isOz && META[sel].units.length > 0 && (<div className="range mt-units">{META[sel].units.map(([l, v]) => <button key={v} className={unit === v ? "on" : ""} onClick={() => setUnit(v)}>{l}</button>)}</div>)}
        {derr ? <p className="down">{derr}</p> : !det ? <div className="skeleton" style={{ height: 320 }} /> : (
          <div style={{ height: 340 }}>
            <ResponsiveContainer>
              <AreaChart data={chart} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                <defs><linearGradient id="mg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={META[sel].color} stopOpacity={0.5} /><stop offset="100%" stopColor={META[sel].color} stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid stroke="rgba(255,255,255,.05)" vertical={false} />
                <XAxis dataKey="d" tickFormatter={(d) => (range === "1m" || range === "3m" ? d.slice(5) : range === "6m" || range === "1y" ? d.slice(0, 7) : d.slice(0, 4))} minTickGap={50} stroke="#6b7194" tickLine={false} />
                <YAxis domain={["auto", "auto"]} tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : Math.round(v))} stroke="#6b7194" tickLine={false} axisLine={false} width={50} />
                <Tooltip contentStyle={tip} labelStyle={{ color: "#9aa0c3" }} formatter={(v) => [money(v), "Price"]} />
                <Area type="monotone" dataKey="v" stroke={META[sel].color} strokeWidth={2} fill="url(#mg)" dot={false} isAnimationActive={false} connectNulls />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {st && (
        <>
          <div className="mt-periods">{PERIODS.map(([l, k]) => (<div key={k} className="card"><span>{l}</span><b className={`mono ${tone(st.chg[k])}`}>{pct(st.chg[k], 1)}</b></div>))}</div>

          <div className="mt-3">
            <div className="card"><span className="lab"><History size={13} /> All-time high</span><b className="mono">{money(isOz && inr ? perG(st.ath) * (unit || 1) / (1 + prem / 100) * (1 + prem / 100) : st.ath)}</b><small className="muted">on {fmtD(st.ath_date)}</small><small className={`mono ${tone(st.from_ath)}`}>{pct(st.from_ath, 1)} from the peak</small></div>
            <div className="card"><span className="lab"><TrendingUp size={13} /> 52-week high</span><b className="mono up">{money(isOz && inr ? perG(st.hi52) * (unit || 1) : st.hi52)}</b><small className="muted">on {fmtD(st.hi52_date)}</small></div>
            <div className="card"><span className="lab"><TrendingDown size={13} /> 52-week low</span><b className="mono down">{money(isOz && inr ? perG(st.lo52) * (unit || 1) : st.lo52)}</b><small className="muted">on {fmtD(st.lo52_date)}</small></div>
          </div>
          <div className="mt-note"><Info size={14} /> Highs and lows above use the international price. Current streak: <b>{st.streak.days} {st.streak.dir === "up" ? "up" : "down"} day{st.streak.days > 1 ? "s" : ""} in a row</b>. Yearly volatility {pct(st.volatility, 0)}. History since {fmtD(st.since)}.</div>

          <div className="card">
            <h3><CalendarDays size={16} /> When it rose and fell: last 24 months</h3>
            <div style={{ height: 210 }}><ResponsiveContainer><BarChart data={st.monthly.map((m) => ({ m: m.m.slice(2), v: +(m.chg * 100).toFixed(1) }))}>
              <XAxis dataKey="m" stroke="#6b7194" tickLine={false} interval={1} fontSize={11} />
              <Tooltip cursor={{ fill: "rgba(255,255,255,.04)" }} formatter={(v) => `${v}%`} contentStyle={tip} />
              <Bar dataKey="v" radius={[5, 5, 0, 0]}>{st.monthly.map((m, i) => <Cell key={i} fill={m.chg >= 0 ? "#2dffb0" : "#ff4d7a"} />)}</Bar>
            </BarChart></ResponsiveContainer></div>
          </div>

          <div className="mt-2">
            <div className="card"><h3><TrendingUp size={16} /> Biggest one-day rises (10 years)</h3>{st.best_days.map((d) => (<div key={d.d} className="mt-row"><span className="mono">{fmtD(d.d)}</span><b className="mono up">{pct(d.chg, 2)}</b></div>))}</div>
            <div className="card"><h3><TrendingDown size={16} /> Biggest one-day falls (10 years)</h3>{st.worst_days.map((d) => (<div key={d.d} className="mt-row"><span className="mono">{fmtD(d.d)}</span><b className="mono down">{pct(d.chg, 2)}</b></div>))}</div>
          </div>

          <div className="card">
            <h3><CalendarDays size={16} /> Which months it usually rises or falls</h3>
            <div className="bx-months">{MONTHS.map((m, i) => {
              const v = st.season[String(i + 1)]; const a = v?.avg ?? 0;
              const bg = a >= 0 ? `rgba(45,255,176,${Math.min(0.15 + a * 8, 0.85)})` : `rgba(255,77,122,${Math.min(0.15 + Math.abs(a) * 8, 0.85)})`;
              return (<div key={m} className={`bx-mo ${i === new Date().getMonth() ? "now" : ""}`} style={{ background: v ? bg : "rgba(255,255,255,.05)" }} title={v ? `${m}: average ${pct(a, 1)}, up in ${Math.round(v.win * 100)}% of years` : m}>{m}<b>{v ? pct(a, 1) : "-"}</b></div>);
            })}</div>
            <p className="muted" style={{ marginTop: 10, fontSize: 13 }}>Average monthly change over the last ~25 years. White outline is this month. Seasonality is a tendency, not a promise.</p>
          </div>

          <div className="card">
            <h3><History size={16} /> Year-by-year returns</h3>
            <div style={{ height: 200 }}><ResponsiveContainer><BarChart data={Object.entries(st.yearly).map(([y, v]) => ({ y, v: +(v * 100).toFixed(1) }))}>
              <XAxis dataKey="y" stroke="#6b7194" tickLine={false} fontSize={11} />
              <Tooltip cursor={{ fill: "rgba(255,255,255,.04)" }} formatter={(v) => `${v}%`} contentStyle={tip} />
              <Bar dataKey="v" radius={[5, 5, 0, 0]}>{Object.entries(st.yearly).map(([y, v]) => <Cell key={y} fill={v >= 0 ? "#2dffb0" : "#ff4d7a"} />)}</Bar>
            </BarChart></ResponsiveContainer></div>
          </div>

          <div className="card">
            <h3>Last 30 trading days (international price, {isOz ? "$ per oz" : "$ per lb"})</h3>
            <div className="scroll"><table className="mt-days">
              <thead><tr><th>Date</th><th>Opened</th><th>High</th><th>Low</th><th>Closed</th><th>Change</th></tr></thead>
              <tbody>{det.rows.map((r) => (<tr key={r.d}><td className="mono">{r.d}</td><td className="mono">{usd(r.o)}</td><td className="mono up">{usd(r.h)}</td><td className="mono down">{usd(r.l)}</td><td className="mono"><b>{usd(r.c)}</b></td><td className={`mono ${tone(r.chg)}`}>{r.chg >= 0 ? "▲" : "▼"} {pct(r.chg, 2)}</td></tr>))}</tbody>
            </table></div>
          </div>
        </>
      )}

      <div className="card mt-dia">
        <h3><Gem size={16} /> What about diamonds?</h3>
        <p>Diamonds do not trade on an exchange, so there is <b>no free live diamond price</b>. Prices depend on the 4Cs and are set by dealers, so a live "diamond rate" would be made up. These listed companies only show <b>demand for diamonds and jewellery</b>, they are not a diamond price:</p>
        <div className="mt-prox">{ov.proxies.map((p) => (<div key={p.symbol}><span>{p.label}</span><b className="mono">{p.currency === "INR" ? "₹" : p.currency === "USD" ? "$" : ""}{Number(p.price).toLocaleString(p.currency === "INR" ? "en-IN" : "en-US")}{p.currency === "GBp" ? " p" : ""}</b><small className={`mono ${tone(p.chg_1d)}`}>{pct(p.chg_1d, 2)} today</small></div>))}</div>
      </div>

      {ov.headlines?.length > 0 && (
        <div className="card">
          <h3><Newspaper size={16} /> Latest gold and silver news</h3>
          <div className="pl-news">{ov.headlines.map((h, i) => (<a key={i} href={h.url || undefined} target="_blank" rel="noreferrer"><small className="muted">{h.source} · {(h.published || "").slice(0, 10)}</small><b>{h.title}</b></a>))}</div>
        </div>
      )}

      <div className="card bp-note"><AlertTriangle size={16} /> Rates come from international futures (COMEX) and are converted at the USD/INR rate, with free data that can be about 15 minutes delayed. They are not MCX or jeweller rates. Forecasts are model opinions, not advice. Check your jeweller or broker before buying.</div>
    </div>
  );
}
