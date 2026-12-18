import { useEffect, useState } from "react";
import {
  AlertTriangle, ArrowRight, BarChart3, Ban, CalendarDays, Globe, Hourglass, Layers, LineChart, Newspaper, RefreshCw, Rocket, ShieldCheck,
  Sparkles, Tag, Target, ExternalLink, Zap, Search as SearchIcon, ArrowUpRight, ShieldAlert, Clock, TrendingUp, TrendingDown, History, Flame,
} from "lucide-react";
import { api } from "../api.js";
import { money, pct } from "../util.js";
import Pulse from "./Pulse.jsx";
import "../buy.css";
import "../when.css";

const CAT = {
  News: [Newspaper, "#00d4ff"], Earnings: [BarChart3, "#2dffb0"], Sector: [Layers, "#9b8bff"],
  Technical: [LineChart, "#ffc857"], Macro: [Globe, "#ff7ad9"], Valuation: [Tag, "#ff9a3d"],
};
const STEPS = [
  "Collecting each stock's full price history",
  "Reading the latest headlines",
  "Searching Google for fresh news, results and macro events",
  "Checking war, oil, gold, rates and sector views",
  "Building the timeline and ranking the best buys",
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (iso) => (iso ? new Date(iso).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "-");
const fmtDate = (s) => {
  if (!s) return "-";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : null;
  return d && !isNaN(d) ? d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : s;
};
const signed = (c, v) => `${v >= 0 ? "+" : "−"}${money(c, Math.abs(v))}`;

function plan(p) {
  const price = p.price;
  const m = p.expected_move_pct ?? 8;
  const hot = (p.rsi14 ?? 50) > 70;
  const stopPct = Math.max(4, Math.min(12, Math.abs(m) * 0.5));
  const bull = Math.max(p.bull_case_pct ?? m * 1.6, m);
  const bear = -Math.abs(p.bear_case_pct ?? stopPct * 1.3);
  return {
    ...p, m, hot, stopPct, bull, bear,
    target: price * (1 + m / 100), bullP: price * (1 + bull / 100), bearP: price * (1 + bear / 100),
    stop: price * (1 - stopPct / 100),
    lo: hot ? price * 0.94 : price * 0.985, hi: hot ? price * 0.975 : price * 1.01, rr: m / stopPct,
  };
}

function Spark({ d }) {
  if (!d || d.length < 2) return null;
  const mn = Math.min(...d), mx = Math.max(...d), w = 180, h = 54;
  const pts = d.map((v, i) => `${(i / (d.length - 1)) * w},${h - 4 - ((v - mn) / (mx - mn || 1)) * (h - 8)}`).join(" ");
  const up = d[d.length - 1] >= d[0];
  const c = up ? "#2dffb0" : "#ff4d7a";
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="bx-spark">
      <defs><linearGradient id={`g${up}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c} stopOpacity=".35" /><stop offset="1" stopColor={c} stopOpacity="0" /></linearGradient></defs>
      <polygon points={`0,${h} ${pts} ${w},${h}`} fill={`url(#g${up})`} />
      <polyline points={pts} fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function Loading() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => Math.min(x + 1, STEPS.length - 1)), 4500);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="card bx-load">
      <div className="bx-orb"><Sparkles size={30} /></div>
      <h2>Researching the best stocks to buy...</h2>
      <ul>{STEPS.map((s, k) => (<li key={k} className={k < i ? "done" : k === i ? "now" : ""}><i />{s}</li>))}</ul>
      <p className="muted">This does live Google research once per update slot, then everyone reuses it. The first run can take 20-40 seconds.</p>
    </div>
  );
}

function Outlook({ p }) {
  const c = p.currency;
  const range = p.bullP - p.bearP || 1;
  const at = (v) => `${Math.max(0, Math.min(100, ((v - p.bearP) / range) * 100))}%`;
  const h = p.hist;
  return (
    <section className="bx-out">
      <div className="bx-out-head">
        <h3><Target size={16} /> Price outlook for the next {p.horizon || "3-6 months"}</h3>
        <span className="bx-basis"><Newspaper size={12} /> News <i>+</i> <History size={12} /> Full history</span>
      </div>
      <div className="bx-out-grid">
        <div className="bx-o up">
          <span className="lbl"><TrendingUp size={15} /> Can rise to</span>
          <b className="mono">{money(c, p.target)}</b>
          <em className="mono">{pct(p.m / 100)} · {signed(c, p.target - p.price)} per share</em>
          <small>AI expected price</small>
        </div>
        <div className="bx-o now">
          <span className="lbl">Price now</span>
          <b className="mono">{money(c, p.price)}</b>
          <Spark d={p.spark} />
          <small>last 60 sessions</small>
        </div>
        <div className="bx-o down">
          <span className="lbl"><TrendingDown size={15} /> Can fall to</span>
          <b className="mono">{money(c, p.bearP)}</b>
          <em className="mono">{pct(p.bear / 100)} · {signed(c, p.bearP - p.price)} per share</em>
          <small>if the risks play out</small>
        </div>
      </div>
      <div className="bx-ladder" aria-hidden="true">
        <div className="bx-track" />
        <i className="mk bear" style={{ left: at(p.bearP) }} />
        <i className="mk now" style={{ left: at(p.price) }} />
        <i className="mk base" style={{ left: at(p.target) }} />
        <i className="mk bull" style={{ left: at(p.bullP) }} />
      </div>
      <div className="bx-scen">
        <div className="bull"><span>Best case</span><b className="mono">{money(c, p.bullP)}</b><small className="up">{pct(p.bull / 100)}</small></div>
        <div className="base"><span>Expected</span><b className="mono">{money(c, p.target)}</b><small className="up">{pct(p.m / 100)}</small></div>
        <div className="bear"><span>Worst case</span><b className="mono">{money(c, p.bearP)}</b><small className="down">{pct(p.bear / 100)}</small></div>
      </div>
      {p.scenario_note && <p className="bx-snote">{p.scenario_note}</p>}
      {h && (
        <p className="bx-hist"><History size={14} /> <span>Since {h.since}, this stock ended higher in <b>{Math.round(h.win_rate * 100)}%</b> of 6-month periods. A typical 6-month move was <b className="mono">{pct(h.p10, 0)}</b> to <b className="mono">{pct(h.p90, 0)}</b> (middle <b className="mono">{pct(h.p50, 0)}</b>).</span></p>
      )}
    </section>
  );
}

function nearest(ttt, side, x) {
  const t = ttt?.[side];
  if (!t) return null;
  const keys = Object.keys(t).filter((k) => t[k]).map(Number);
  if (!keys.length) return null;
  const k = keys.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));
  return { k, ...t[k] };
}

function When({ p }) {
  const up = nearest(p.ttt, "up", Math.abs(p.m));
  const dn = nearest(p.ttt, "down", Math.abs(p.bear));
  const dt = p.days_to_target, td = p.target_dates;
  const season = p.season;
  const nowM = new Date().getMonth();
  const ranked = season ? Object.entries(season).filter(([, v]) => v.n >= 5).sort((a, b) => b[1].avg - a[1].avg) : [];
  const strong = ranked.slice(0, 2).map(([k]) => MONTHS[k - 1]);
  const weak = ranked.slice(-2).reverse().map(([k]) => MONTHS[k - 1]);
  const tl = p.timeline || [];
  const dir = { up: [TrendingUp, "up"], down: [TrendingDown, "down"], sideways: [ArrowRight, "sideways"] };
  const weeks = (d) => Math.max(1, Math.round(d / 5));

  return (
    <section className="bx-when">
      <h3><CalendarDays size={16} /> When can it move? Days, dates and timing</h3>

      <div className="bx-w3">
        <div className="up">
          <span><Hourglass size={12} style={{ verticalAlign: -2 }} /> Reach the expected price</span>
          {dt ? <b className="mono">~{dt.likely} days</b> : <b className="mono">-</b>}
          <small>{dt ? `Range ${dt.min} to ${dt.max} days.` : "No AI estimate available."}{td ? ` Likely around ${fmtDate(td.likely)} (earliest ${fmtDate(td.earliest)}, latest ${fmtDate(td.latest)}).` : ""}</small>
        </div>
        <div className="up">
          <span><History size={12} style={{ verticalAlign: -2 }} /> History: time to rise</span>
          {up ? <b className="mono">+{up.k}% in ~{weeks(up.median)} wks</b> : <b className="mono">-</b>}
          <small>{up ? `In its past, a ${up.k}% rise took a median of ${up.median} trading days (typical ${up.p25} to ${up.p75}). It happened within a year in ${Math.round(up.hit * 100)}% of starts.` : "Not enough history."}</small>
        </div>
        <div className="dn">
          <span><History size={12} style={{ verticalAlign: -2 }} /> History: time to fall</span>
          {dn ? <b className="mono">−{dn.k}% in ~{weeks(dn.median)} wks</b> : <b className="mono">-</b>}
          <small>{dn ? `A ${dn.k}% drop took a median of ${dn.median} trading days (typical ${dn.p25} to ${dn.p75}) and happened within a year in ${Math.round(dn.hit * 100)}% of starts.` : "Not enough history."}</small>
        </div>
      </div>

      {season && (
        <div>
          <h3 style={{ marginBottom: 10 }}><CalendarDays size={14} /> Which months it usually rises or falls</h3>
          <div className="bx-months">
            {MONTHS.map((m, i) => {
              const v = season[String(i + 1)];
              const a = v?.avg ?? 0;
              const bg = a >= 0 ? `rgba(45,255,176,${Math.min(0.15 + a * 5, 0.85)})` : `rgba(255,77,122,${Math.min(0.15 + Math.abs(a) * 5, 0.85)})`;
              return (<div key={m} className={`bx-mo ${i === nowM ? "now" : ""}`} style={{ background: v ? bg : "rgba(255,255,255,.05)" }} title={v ? `${m}: average ${pct(a, 1)}, up in ${Math.round(v.win * 100)}% of years` : m}>{m}<b>{v ? pct(a, 1) : "-"}</b></div>);
            })}
          </div>
          {strong.length > 0 && <p className="bx-msum" style={{ marginTop: 10 }}>Usually strongest in <b>{strong.join(" and ")}</b>, weakest in <b>{weak.join(" and ")}</b>. White outline = this month. Past seasonality is a tendency, not a promise.</p>}
        </div>
      )}

      {tl.length > 0 && (
        <div>
          <h3 style={{ marginBottom: 12 }}><Clock size={14} /> Expected path, phase by phase (based on news and events)</h3>
          <div className="bx-tl">
            {tl.map((ph, k) => {
              const [Icon, cls] = dir[ph.direction] || dir.sideways;
              return (
                <div key={k} className={`bx-ph ${cls}`}>
                  <span className="bx-dot"><Icon size={13} /></span>
                  <div>
                    <div className="when">{ph.window}<em>{ph.expected_move_pct != null ? pct(ph.expected_move_pct / 100) : ""} {ph.direction === "up" ? "expected rise" : ph.direction === "down" ? "possible dip" : "sideways"}</em></div>
                    <p>{ph.reason}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {p.key_dates?.length > 0 && (
        <div>
          <h3 style={{ marginBottom: 10 }}><CalendarDays size={14} /> Dates to watch</h3>
          <div className="bx-kd">{p.key_dates.map((k, i) => (<div key={i}><span className={`d ${k.impact}`}>{fmtDate(k.date)}</span><span>{k.event}</span></div>))}</div>
        </div>
      )}

      {p.macro_sensitivity?.length > 0 && (
        <div>
          <h3 style={{ marginBottom: 10 }}><Flame size={14} /> If this happens, what does it do to this stock?</h3>
          <div className="bx-ms">{p.macro_sensitivity.map((m, i) => (
            <div key={i}><div className="t"><span>{m.event}</span><span className={`pill2 ${m.effect}`}>{m.effect === "up" ? "Helps" : m.effect === "down" ? "Hurts" : "Neutral"}</span></div><p>{m.how}</p></div>
          ))}</div>
        </div>
      )}
    </section>
  );
}

function Pick({ p0, i, onPick }) {
  const p = plan(p0);
  const reasons = p.reasons || [];
  return (
    <article className={`bx-pick r${i}`}>
      <div className="bx-in">
        <div className="bx-top">
          <div className="bx-rank">#{i + 1}</div>
          <div className="bx-name">
            <div className="bx-tags"><span className="bx-buy"><Rocket size={13} /> BUY</span>{p.hot && <span className="bx-wait">Overbought: buy on a dip</span>}<span className="mono muted">{p.symbol} · {p.horizon || "3-6 months"}</span></div>
            <h2>{p.name}</h2>
            <p className="bx-thesis">{p.thesis}</p>
          </div>
          <div className="bx-right">
            <div className="bx-conv" style={{ background: `conic-gradient(var(--up) ${(p.conviction || 0) * 3.6}deg, rgba(255,255,255,.1) 0)` }}><span>{p.conviction ?? "-"}<small>conviction</small></span></div>
          </div>
        </div>

        <Outlook p={p} />
        <When p={p} />

        <div className="bx-tiles bx-tiles6">
          <div><span>{p.hot ? "Wait for dip to" : "Buy zone"}</span><b className="mono">{money(p.currency, p.lo)} - {money(p.currency, p.hi)}</b></div>
          <div><span><ShieldCheck size={12} /> Stop-loss (exit)</span><b className="mono down">{money(p.currency, p.stop)}</b></div>
          <div><span>Reward : Risk</span><b className="mono">{p.rr.toFixed(1)} : 1</b></div>
          <div><span>1 year</span><b className={`mono ${p.ret_1y >= 0 ? "up" : "down"}`}>{pct(p.ret_1y)}</b></div>
          <div><span>RSI (14)</span><b className="mono">{p.rsi14}</b></div>
          <div><span>All-time CAGR</span><b className={`mono ${p.cagr >= 0 ? "up" : "down"}`}>{pct(p.cagr)}</b></div>
        </div>

        <div>
          <h3 className="bx-h"><Zap size={16} /> Why you can buy it</h3>
          <div className="bx-reasons">
            {reasons.map((r, k) => {
              const [Icon, col] = CAT[r.category] || CAT.Technical;
              return (
                <div key={k} className="bx-reason" style={{ "--c": col }}>
                  <span className="bx-chip"><Icon size={13} /> {r.category}</span>
                  <b>{r.title}</b>
                  <p>{r.detail}</p>
                </div>
              );
            })}
          </div>
        </div>

        {p.news?.length > 0 && (
          <div>
            <h3 className="bx-h"><Newspaper size={16} /> News behind this pick</h3>
            <div className="bx-news">
              {p.news.map((n, k) => (
                <a key={k} href={n.url || undefined} target="_blank" rel="noreferrer">
                  <small className="muted">{n.source} · {(n.published || "").slice(0, 10)}</small>
                  <b>{n.title}</b>
                  <ExternalLink size={13} />
                </a>
              ))}
            </div>
          </div>
        )}

        <div className="bx-two">
          <div className="bx-box g"><h4><ArrowUpRight size={15} /> What can push it higher</h4><ul>{(p.catalysts || []).map((x, k) => <li key={k}>{x}</li>)}</ul></div>
          <div className="bx-box r"><h4><ShieldAlert size={15} /> What can go wrong</h4><ul>{(p.key_risks || []).map((x, k) => <li key={k}>{x}</li>)}</ul></div>
        </div>

        {p.buy_advice && <div className="bx-advice"><Sparkles size={15} /> {p.buy_advice}</div>}
        <button className="bp-btn" onClick={() => onPick(p.symbol)}>Open full analysis, chart and daily prices →</button>
      </div>
    </article>
  );
}

export default function Buy({ market, onPick }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [n, setN] = useState(0);
  const [tick, setTick] = useState(Date.now());
  const [forcing, setForcing] = useState(false);

  useEffect(() => { setD(null); }, [market]);

  useEffect(() => {
    let alive = true;
    setErr(null);
    api.buy(market).then((r) => alive && setD(r)).catch((e) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [market, n]);

  // Wake up every 30s; when the saved research expires (next checkpoint) fetch the new one automatically.
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (d?.valid_until && tick > Date.parse(d.valid_until) + 3000) setN((x) => x + 1);
  }, [tick]);

  // Breaking news: re-run the research now instead of waiting for the next checkpoint.
  const refreshNow = () => {
    setForcing(true);
    api.buy(market, true).then(setD).catch((e) => setErr(e.message)).finally(() => setForcing(false));
  };

  if (err && !d) return (<div className="card err"><AlertTriangle /> {err}<button className="ghost" onClick={() => setN(n + 1)}>Retry</button></div>);
  if (!d) return (<div className="stack"><Loading /></div>);

  const source = d.from_browser ? "Loaded instantly from your device, no new research was run."
    : d.force_denied ? "A re-research already ran in the last 15 minutes, so the saved result is shown."
    : d.cached ? "Reused from the server's saved research."
    : "Fresh research just ran.";

  return (
    <div className="stack fade">
      <section className="hero">
        <span className="pill"><Rocket size={13} style={{ verticalAlign: -2 }} /> Buy Stocks · {market === "IN" ? "India NSE" : "US market"}</span>
        <h1>Buy these. <span className="grad">Here is exactly why and when.</span></h1>
        <p>How high, how low, how many days, which dates, and what news or world events can change the picture.</p>
      </section>

      <Pulse market={market} researchAt={d.generated_at} onRefresh={refreshNow} refreshing={forcing} />

      <div className="bx-banner">
        <div className="bx-bhead">
          <span className={`bx-live ${d.grounded ? "on" : "off"}`}><i />{d.grounded ? "Live Google research" : "Price-history mode"}</span>
          {d.model && <span className="mono muted">{d.model}</span>}
          <button className="ghost" onClick={() => setN(n + 1)}><RefreshCw size={14} /> Check for update</button>
        </div>
        <div className="bx-sched">
          <span><Clock size={13} /> Researched <b>{fmt(d.generated_at)}</b></span>
          <span>Next fresh research <b>{fmt(d.valid_until)}</b></span>
          <span className="muted">{source}</span>
        </div>
        <p className="bx-ctx">{d.market_context}</p>
        {d.macro_watch?.length > 0 && (
          <div className="bx-mw">
            {d.macro_watch.map((w, k) => (
              <div key={k}>
                <b><Flame size={13} style={{ verticalAlign: -2 }} /> If: {w.trigger}</b>
                <p>{w.effect_on_market}</p>
                <div className="ch">
                  {w.winners?.map((s) => <span key={s} className="u">▲ {s.replace(".NS", "")}</span>)}
                  {w.losers?.map((s) => <span key={s} className="d">▼ {s.replace(".NS", "")}</span>)}
                </div>
              </div>
            ))}
          </div>
        )}
        {!d.grounded && <p className="warn">Live news research failed ({d.error}). Showing picks from price history only. It will retry automatically in a few minutes.</p>}
        {d.queries?.length > 0 && <div className="bx-q"><SearchIcon size={13} /> Searched: {d.queries.map((q, k) => <span key={k}>{q}</span>)}</div>}
        <p className="muted bx-rule">Research refreshes 30 minutes after the market opens, then every hour until the close, and early if market-moving news breaks.</p>
      </div>

      {d.picks.map((p, i) => <Pick key={p.symbol} p0={p} i={i} onPick={onPick} />)}

      {d.avoid?.length > 0 && (
        <div className="card bx-avoid">
          <h3 className="down"><Ban size={16} /> Not now</h3>
          <div className="bx-av">{d.avoid.map((a) => (<div key={a.symbol}><b>{a.name}</b> <span className="mono muted">{a.symbol} · {money(a.currency, a.price)}</span><p>{a.reason}</p></div>))}</div>
        </div>
      )}

      {d.sources?.length > 0 && (
        <div className="card">
          <h3><Globe size={16} /> Sources Gemini used</h3>
          <div className="bx-src">{d.sources.map((s, k) => <a key={k} href={s.uri} target="_blank" rel="noreferrer">{s.title}</a>)}</div>
        </div>
      )}

      <div className="card bp-note"><AlertTriangle size={16} /> These are AI research opinions, not guarantees. Dates and timings are estimates: markets can move faster, slower or the other way when news changes. The worst case can be worse than shown. Never invest money you cannot afford to lose.</div>
    </div>
  );
}
