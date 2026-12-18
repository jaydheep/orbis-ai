import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  AlertTriangle, ArrowDownRight, ArrowUpRight, Bitcoin, Clock, Cpu, Globe, LayoutGrid, Landmark, Newspaper, RefreshCw, Search, ShieldAlert, Sparkles, TrendingDown, TrendingUp, Zap, Flame,
} from "lucide-react";
import { api } from "../api.js";
import { pct, tone } from "../util.js";
import "../hub.css";

const META = {
  ai: { icon: Cpu, title: "Tech & AI", a: "AI is moving fast.", b: "Here is the latest.", sub: "The newest AI and tech developments, the stocks riding them, and how AI stocks compare with the market.", view: "cards", cmp: "AI stocks vs Nasdaq, last 12 months (both start at 100)" },
  crypto: { icon: Bitcoin, title: "Crypto", a: "Crypto, live.", b: "Prices and the news moving them.", sub: "Bitcoin, Ethereum and major coins with the latest headlines and an AI briefing.", view: "cards", cmp: "Bitcoin vs Ethereum vs Solana, last 12 months (all start at 100)" },
  economy: { icon: Landmark, title: "Economy", a: "The big picture.", b: "Rates, rupee, oil and fear.", sub: "Interest rates, inflation, the rupee and dollar, bond yields, oil and volatility, and what central banks are doing.", view: "cards" },
  world: { icon: Globe, title: "World Markets", a: "Every major market,", b: "one heatmap.", sub: "US, Europe, Asia and India indices side by side, with the news driving global risk appetite.", view: "heat" },
  sectors: { icon: LayoutGrid, title: "Sectors", a: "Where is money flowing?", b: "Leaders and laggards.", sub: "Indian and US sectors ranked by performance, so you can see what is leading and what is lagging.", view: "heat" },
};
const PERIODS = [["1D", "chg_1d", 24], ["1W", "chg_1w", 12], ["1M", "chg_1m", 7], ["3M", "chg_3m", 4], ["1Y", "chg_1y", 1.6]];
const COLORS = ["#2dffb0", "#00d4ff", "#ffc857", "#ff7ad9", "#9b8bff"];
const ago = (m) => (m == null ? "" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`);
const fmtPrice = (t) => { const v = t.price; return `${t.unit}${Number(v).toLocaleString(t.unit === "₹" ? "en-IN" : "en-US", { maximumFractionDigits: v >= 1000 ? 0 : v >= 1 ? 2 : 4 })}`; };
const tip = { background: "rgba(10,12,28,.94)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 12 };

function Spark({ d }) {
  if (!d || d.length < 2) return null;
  const v = d.filter((x) => x != null);
  const mn = Math.min(...v), mx = Math.max(...v), w = 140, h = 36;
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * w},${h - 3 - ((x - mn) / (mx - mn || 1)) * (h - 6)}`).join(" ");
  const up = v[v.length - 1] >= v[0];
  return (<svg viewBox={`0 0 ${w} ${h}`} className="hb-spark"><polyline points={pts} fill="none" stroke={up ? "#2dffb0" : "#ff4d7a"} strokeWidth="2" strokeLinejoin="round" /></svg>);
}

export default function Hub({ topic, onPick }) {
  const M = META[topic];
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [n, setN] = useState(0);
  const [period, setPeriod] = useState("chg_1d");
  const [q, setQ] = useState("");
  const [more, setMore] = useState(false);

  useEffect(() => {
    let alive = true;
    setD(null); setErr(null); setQ(""); setMore(false);
    const load = () => api.hub(topic).then((r) => alive && (setD(r), setErr(null))).catch((e) => alive && setErr(e.message));
    load();
    const t = setInterval(load, 180000); // latest headlines and prices every 3 minutes while the page is open
    return () => { alive = false; clearInterval(t); };
  }, [topic, n]);

  const tiles = useMemo(() => (d ? [...d.tiles].sort((a, b) => (b[period] ?? -9) - (a[period] ?? -9)) : []), [d, period]);
  const impact = useMemo(() => {
    const m = {};
    d?.ai?.key_developments?.forEach((k) => k.headline_ids?.forEach((i) => { m[i] = k.impact; }));
    return m;
  }, [d]);

  if (err && !d) return (<div className="card err"><AlertTriangle /> {err}<button className="ghost" onClick={() => setN(n + 1)}>Retry</button></div>);
  if (!d) return (<div className="stack"><div className="skeleton" style={{ height: 150 }} /><div className="skeleton" style={{ height: 320 }} /><p className="muted center">Loading the latest {M.title} data and news...</p></div>);

  const ai = d.ai;
  const scale = PERIODS.find((p) => p[1] === period)[2];
  const heat = (v) => (v == null ? "rgba(255,255,255,.06)" : v >= 0 ? `rgba(45,255,176,${Math.min(0.14 + v * scale, 0.8)})` : `rgba(255,77,122,${Math.min(0.14 + Math.abs(v) * scale, 0.8)})`);
  const heads = d.headlines.map((h, i) => ({ ...h, i })).filter((h) => !q || (h.title + h.source).toLowerCase().includes(q.toLowerCase()));
  const shown = more ? heads : heads.slice(0, 12);
  const chart = d.compare ? d.compare.dates.map((dt, i) => ({ d: dt, ...Object.fromEntries(d.compare.lines.map((l) => [l.name, l.values[i]])) })) : null;
  const Icon = M.icon;

  return (
    <div className="stack fade">
      <section className="hero">
        <span className="pill"><Icon size={13} style={{ verticalAlign: -2 }} /> {M.title}</span>
        <h1>{M.a} <span className="grad">{M.b}</span></h1>
        <p>{M.sub}</p>
      </section>

      <div className="card hb-bar">
        <span className="hb-live"><i />Live</span>
        <span className="muted"><Clock size={13} style={{ verticalAlign: -2 }} /> Updated {new Date(d.updated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · refreshes every 3 min · {d.headlines.length} headlines from the last 2 days</span>
        <button className="ghost" onClick={() => setN(n + 1)}><RefreshCw size={14} /> Refresh</button>
      </div>

      {ai ? (
        <div className={`card hb-ai ${ai.mood}`}>
          <div className="hb-aih"><span className={`badge ${ai.mood === "Bullish" ? "bullish" : ai.mood === "Bearish" ? "bearish" : "neutral"}`}>{ai.mood}</span><span className="muted"><Sparkles size={13} style={{ verticalAlign: -2 }} /> AI briefing from the latest headlines</span></div>
          <h2>{ai.headline}</h2>
          <p className="hb-sum">{ai.summary}</p>

          {ai.themes?.length > 0 && (<div className="hb-themes">{ai.themes.map((t, i) => (<div key={i} className={t.momentum}><b>{t.momentum === "rising" ? <TrendingUp size={14} /> : t.momentum === "fading" ? <TrendingDown size={14} /> : <Zap size={14} />} {t.name}</b><small>{t.momentum}</small><p>{t.detail}</p></div>))}</div>)}

          <h3 className="hb-h"><Flame size={15} /> Key developments</h3>
          <div className="hb-dev">
            {ai.key_developments?.map((k, i) => {
              const src = k.headline_ids?.map((id) => d.headlines[id]).find(Boolean);
              return (
                <div key={i} className={`hb-d ${k.impact}`}>
                  <div className="hb-dt"><span className={`pill2 ${k.impact}`}>{k.impact === "positive" ? "Positive" : k.impact === "negative" ? "Negative" : "Neutral"}</span><b>{k.title}</b></div>
                  <p>{k.detail}</p>
                  {src?.url && <a href={src.url} target="_blank" rel="noreferrer">Read: {src.source || "source"} ↗</a>}
                </div>
              );
            })}
          </div>

          <div className="hb-two">
            <div className="hb-box"><h4>What it means for investors</h4><p>{ai.investor_note}</p><h4 style={{ marginTop: 12 }}>Outlook</h4><p>{ai.outlook}</p></div>
            <div className="hb-box r"><h4><ShieldAlert size={14} /> Risks</h4><ul>{ai.risks?.map((r, i) => <li key={i}>{r}</li>)}</ul></div>
          </div>

          {ai.watchlist?.length > 0 && (
            <div><h3 className="hb-h"><Search size={15} /> AI watchlist (tap for full analysis)</h3>
              <div className="hb-watch">{ai.watchlist.map((w, i) => {
                const t = d.tiles.find((x) => x.symbol === w.symbol);
                return (<button key={i} className={w.view} onClick={() => onPick(w.symbol)}><b>{w.view === "up" ? <ArrowUpRight size={14} /> : w.view === "down" ? <ArrowDownRight size={14} /> : null} {t?.name || w.symbol}</b><span>{w.reason}</span></button>);
              })}</div></div>
          )}
        </div>
      ) : (
        <div className="card warn">AI briefing is unavailable right now (the free Gemini quota may be used up). Live prices and headlines below still work.</div>
      )}

      <div className="card">
        <div className="hb-th">
          <h3>{M.view === "heat" ? "Heatmap" : "Live prices"}</h3>
          <div className="range">{PERIODS.map(([l, k]) => <button key={k} className={period === k ? "on" : ""} onClick={() => setPeriod(k)}>{l}</button>)}</div>
        </div>
        {M.view === "heat" ? (
          <div className="hb-heat">{tiles.map((t) => (<button key={t.symbol} style={{ background: heat(t[period]) }} onClick={() => onPick(t.symbol)}><span>{t.name}</span><b className="mono">{pct(t[period], 1)}</b><small className="mono">{fmtPrice(t)}</small></button>))}</div>
        ) : (
          <div className="hb-cards">{tiles.map((t) => (
            <button key={t.symbol} className="hb-card" onClick={() => onPick(t.symbol)}>
              <div className="hb-ct"><b>{t.name}</b><small className="mono muted">{t.symbol}</small></div>
              <div className="hb-px mono">{fmtPrice(t)}</div>
              <div className={`hb-ch mono ${tone(t.chg_1d)}`}>{t.chg_1d >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />} {pct(t.chg_1d, 2)} today</div>
              <Spark d={t.spark} />
              <div className="hb-chips"><span className={tone(t.chg_1w)}>1W {pct(t.chg_1w, 1)}</span><span className={tone(t.chg_1m)}>1M {pct(t.chg_1m, 1)}</span><span className={tone(t.chg_1y)}>1Y {pct(t.chg_1y, 0)}</span></div>
            </button>
          ))}</div>
        )}
        <p className="muted hb-fn">Tap any tile for the full analysis, chart and day-by-day prices. Prices are the latest daily data (free source, can lag a little).</p>
      </div>

      {chart && (
        <div className="card">
          <h3>{M.cmp}</h3>
          <div style={{ height: 320 }}>
            <ResponsiveContainer>
              <LineChart data={chart} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,.05)" vertical={false} />
                <XAxis dataKey="d" tickFormatter={(x) => x.slice(5, 7) + "/" + x.slice(2, 4)} minTickGap={40} stroke="#6b7194" tickLine={false} />
                <YAxis domain={["auto", "auto"]} stroke="#6b7194" tickLine={false} axisLine={false} width={44} />
                <Tooltip contentStyle={tip} labelStyle={{ color: "#9aa0c3" }} />
                {d.compare.lines.map((l, i) => <Line key={l.name} type="monotone" dataKey={l.name} stroke={COLORS[i % COLORS.length]} strokeWidth={i === 0 ? 3 : 2} dot={false} isAnimationActive={false} />)}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="hb-leg">{d.compare.lines.map((l, i) => { const last = l.values[l.values.length - 1]; return (<span key={l.name}><i style={{ background: COLORS[i % COLORS.length] }} />{l.name} <b className={`mono ${last >= 100 ? "up" : "down"}`}>{last >= 100 ? "+" : ""}{(last - 100).toFixed(1)}%</b></span>); })}</div>
        </div>
      )}

      <div className="card">
        <div className="hb-th">
          <h3><Newspaper size={16} /> Latest headlines</h3>
          <label className="hb-find"><Search size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter headlines" /></label>
        </div>
        {shown.length === 0 ? <p className="muted">No headlines found right now.</p> : (
          <div className="hb-news">{shown.map((h) => (
            <a key={h.i} href={h.url || undefined} target="_blank" rel="noreferrer" className={impact[h.i] || ""}>
              <small className="muted">{h.source} · {ago(h.age_min)}{impact[h.i] && <em className={impact[h.i]}> · {impact[h.i]}</em>}</small>
              <b>{h.title}</b>
            </a>
          ))}</div>
        )}
        {!more && heads.length > 12 && <button className="ghost" style={{ margin: "14px auto 0" }} onClick={() => setMore(true)}>Show all {heads.length} headlines</button>}
      </div>

      <div className="card bp-note"><AlertTriangle size={16} /> Headlines come from Google News and prices from Yahoo Finance (free, can lag). The AI briefing only uses those headlines and numbers, so it can miss things. It is a summary, not a forecast or financial advice.</div>
    </div>
  );
}
