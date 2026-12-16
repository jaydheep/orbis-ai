import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, BookOpen, CalendarClock, CheckCircle2, Clock, Gauge, Landmark, Layers, Repeat, ShieldCheck, Target, TimerReset, TrendingUp, Zap, Siren,
} from "lucide-react";
import { api } from "../api.js";
import { money, pct } from "../util.js";
import "../guide.css";

const PRODUCTS = [
  { k: "delivery", icon: Landmark, name: "Delivery", color: "#2dffb0", fit: 3, tag: "Best for our picks",
    best: "Holding for weeks, months or years. This is what the Buy Stocks screen is designed for (3-6 month view).",
    how: "You pay the full amount from your own cash and the shares land in your demat account. Nobody forces you to sell.",
    pros: ["No deadline: you can wait out dips", "No borrowing interest", "Dividends and bonus shares are yours", "Loss is limited to what you invested"],
    risks: ["Needs the full amount in cash", "Money is locked while you hold"],
    when: "You believe in the story for months, you are a beginner, or you are investing savings." },
  { k: "intraday", icon: TimerReset, name: "Intraday", color: "#ff9a3d", fit: 1, tag: "Experts, same day only",
    best: "Buying and selling the same day to catch small moves. Not for our 3-6 month picks.",
    how: "The broker gives leverage (your screenshot shows 5x), so a small margin controls a bigger position. You must close it before the market ends or the broker auto-squares it off.",
    pros: ["Needs only a fraction of the money", "Profit on both up moves and, with shorting, down moves", "No overnight risk"],
    risks: ["A 1% move becomes 5% on your money, in both directions", "Forced square-off, usually shortly before close", "Most beginners lose money here", "Brokerage and taxes eat small profits"],
    when: "You are experienced, watch the screen all day, and always use a stop-loss." },
  { k: "mtf", icon: Layers, name: "MTF (Margin Trading Facility)", color: "#9b8bff", fit: 1, tag: "Leverage with daily interest",
    best: "Delivery shares bought with borrowed money, when you are confident and can afford the interest.",
    how: "You pay only a part (your screenshot: about 1/3.21 of the cost). The broker lends the rest and charges interest every day you hold. The shares are pledged to the broker.",
    pros: ["Hold for days or months with less cash", "Bigger gain if the stock really rises"],
    risks: ["Interest runs every day, so the stock must rise just to break even", "Losses are multiplied by the leverage", "If price falls a lot the broker can sell your shares (margin call)", "Not for beginners"],
    when: "You are experienced, size it small, and have spare cash to top up if the price drops." },
];

const TERMS = [
  [Zap, "Quick vs Smart", "Quick is a one-tap order screen. Smart adds extras like stop-loss and take-profit (GTT) right on the same screen."],
  [Target, "GTT (Good Till Triggered)", "A standing order that waits for your price and fires by itself, even if the app is closed. Brokers keep it alive for a limited period, so check the expiry."],
  [ShieldCheck, "Stop Loss", "Your safety exit. If the price falls to this level the shares are sold automatically so a small loss does not become a big one."],
  [TrendingUp, "Take Profit", "Your goal exit. When the price reaches your target the shares are sold and the profit is locked in."],
  [Repeat, "SIP", "Invests a fixed amount on a schedule (for example monthly). Good for building a position slowly over years without timing the market."],
  [CalendarClock, "AMO (After Market Order)", "If you order when the market is closed (like at 11 PM in your screenshot) it waits and goes in at the next open. The opening price can gap away from what you saw."],
  [Gauge, "Market vs Limit", "A market order buys at whatever price is available. A limit order buys only at your price or better. Limit is safer for thin or fast-moving stocks."],
  [Siren, "MPP protected", "Market Price Protection: the broker caps how far above the last price a market order can fill. That is why your screen reserves about 419 for a 407 share. You usually pay close to the market price, the rest is just held aside."],
];

function isOpen(market) {
  const tz = market === "IN" ? "Asia/Kolkata" : "America/New_York";
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  const g = (t) => parts.find((p) => p.type === t).value;
  const mins = (+g("hour") % 24) * 60 + +g("minute");
  const [o, c] = market === "IN" ? [555, 930] : [570, 960];
  return !["Sat", "Sun"].includes(g("weekday")) && mins >= o && mins < c;
}

function advise(hold, funds, exp) {
  if (hold === "day") {
    return exp === "pro"
      ? { t: "Intraday", c: "#ff9a3d", why: "Same-day trade. Use a strict stop-loss, small size, and close before the broker's square-off time." }
      : { t: "Delivery (or paper-trade first)", c: "#2dffb0", why: "Intraday leverage punishes beginners. Practise with tiny amounts or a virtual account, and prefer Delivery for real money." };
  }
  if (funds === "lev") {
    return exp === "pro"
      ? { t: "MTF, kept small", c: "#9b8bff", why: "Only a small part of your money, with spare cash for margin calls. The stock must beat the daily interest before you profit." }
      : { t: "Delivery", c: "#2dffb0", why: "Leverage multiplies losses. Start with Delivery using your own cash and add a GTT stop-loss." };
  }
  return hold === "years"
    ? { t: "Delivery + SIP", c: "#2dffb0", why: "Buy in monthly parts so one bad entry price does not hurt. Add a GTT stop-loss only if you want a safety net." }
    : { t: "Delivery + GTT stop-loss and target", c: "#2dffb0", why: "This matches our 3-6 month picks. Buy near the buy zone and let GTT manage the exits." };
}

function Choice({ label, value, onChange, opts }) {
  return (
    <div className="gd-q"><span>{label}</span>
      <div className="seg">{opts.map(([k, t]) => <button key={k} className={value === k ? "on" : ""} onClick={() => onChange(k)}>{t}</button>)}</div>
    </div>
  );
}

function Planner({ market }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [sym, setSym] = useState(null);
  const [budget, setBudget] = useState(market === "IN" ? 25000 : 500);
  const [ilev, setIlev] = useState(5);
  const [mlev, setMlev] = useState(3.2);
  const [rate, setRate] = useState(15);
  const [months, setMonths] = useState(3);

  useEffect(() => {
    let alive = true;
    setData(null); setErr(null);
    setBudget(market === "IN" ? 25000 : 500);
    api.scan(market).then((d) => { if (alive) { setData(d); setSym(d.bullish[0]?.symbol || d.table[0]?.symbol); } }).catch((e) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [market]);

  const plan = useMemo(() => {
    if (!data || !sym) return null;
    const s = data.table.find((r) => r.symbol === sym);
    if (!s) return null;
    const pick = data.bullish.find((r) => r.symbol === sym);
    const m = pick?.expected_move_pct ?? Math.round((s.score / 6) * 10) / 10;
    const p = s.price;
    const qty = Math.max(0, Math.floor(budget / p));
    const cost = qty * p;
    const hot = (s.rsi14 ?? 50) > 70;
    const stopPct = Math.max(4, Math.min(12, Math.abs(m) * 0.5));
    const stop = p * (1 - stopPct / 100);
    const target = p * (1 + Math.max(m, 0) / 100);
    const pay = cost / mlev;
    const interest = (cost - pay) * (rate / 100) * (months / 12);
    return { s, m, p, qty, cost, hot, stop, target, stopPct, limit: hot ? p * 0.975 : p * 1.005,
      loss: qty * (p - stop), gain: qty * (target - p), imargin: cost / ilev, pay, interest, be: cost ? interest / cost : 0,
      weak: m <= 0 };
  }, [data, sym, budget, ilev, mlev, rate, months]);

  if (err) return <div className="card err"><AlertTriangle /> {err}</div>;
  if (!data || !plan) return <div className="skeleton" style={{ height: 380 }} />;
  const c = plan.s.currency;
  const open = isOpen(market);
  const moves = [-10, -5, 5, 10];
  const ownPct = (mv, lev, extra = 0) => ((mv / 100) * plan.cost - extra) / (plan.cost / lev);

  return (
    <div className="card gd-plan">
      <div className="gd-phead">
        <h3><BookOpen size={16} /> Order planner (like your broker screen)</h3>
        <span className={`gd-mkt ${open ? "on" : "off"}`}><Clock size={13} /> {open ? "Market open: orders fill now" : "Market closed: broker will place an AMO"}</span>
      </div>

      <div className="gd-inputs">
        <label>Stock<select value={sym} onChange={(e) => setSym(e.target.value)}>{data.table.map((r) => <option key={r.symbol} value={r.symbol}>{r.name} ({r.symbol})</option>)}</select></label>
        <label>Budget {c === "INR" ? "₹" : "$"}<input type="number" min="0" value={budget} onChange={(e) => setBudget(Math.max(0, +e.target.value || 0))} /></label>
      </div>

      {plan.weak && <div className="gd-warn"><AlertTriangle size={15} /> This stock is not an AI buy candidate right now (expected move {plan.m}%). Planning an order here is for learning only.</div>}

      <div className="gd-screen">
        <div className="gd-row"><span>Recommended product</span><b className="up">Delivery</b></div>
        <div className="gd-row"><span>Current price</span><b className="mono">{money(c, plan.p)}</b></div>
        <div className="gd-row"><span>Quantity for your budget</span><b className="mono">{plan.qty} shares</b></div>
        <div className="gd-row"><span>Order type</span><b>Limit at {money(c, plan.limit)} {plan.hot ? "(overbought: wait for a dip)" : ""}</b></div>
        <div className="gd-row"><span>Amount you invest</span><b className="mono">{money(c, plan.cost)}</b></div>
        <div className="gd-row g"><span><TrendingUp size={13} /> GTT take profit</span><b className="mono up">{money(c, plan.target)} (profit about {money(c, plan.gain)})</b></div>
        <div className="gd-row r"><span><ShieldCheck size={13} /> GTT stop loss</span><b className="mono down">{money(c, plan.stop)} (loss about {money(c, plan.loss)})</b></div>
        <div className="gd-row"><span>Reward : Risk</span><b className="mono">{plan.loss ? (plan.gain / plan.loss).toFixed(1) : "-"} : 1</b></div>
        {!open && <div className="gd-amo"><CalendarClock size={15} /> Your order will be placed as an AMO order. It runs at the next market open and the opening price can differ from {money(c, plan.p)}.</div>}
      </div>

      <h4 className="gd-sub">What leverage does to YOUR money (same {money(c, plan.cost)} position)</h4>
      <div className="gd-lev">
        <label>Intraday leverage (x)<input type="number" step="0.1" min="1" value={ilev} onChange={(e) => setIlev(Math.max(1, +e.target.value || 1))} /></label>
        <label>MTF leverage (x)<input type="number" step="0.1" min="1" value={mlev} onChange={(e) => setMlev(Math.max(1, +e.target.value || 1))} /></label>
        <label>MTF interest % / year<input type="number" step="0.5" min="0" value={rate} onChange={(e) => setRate(Math.max(0, +e.target.value || 0))} /></label>
        <label>Holding months<input type="number" min="1" value={months} onChange={(e) => setMonths(Math.max(1, +e.target.value || 1))} /></label>
      </div>
      <small className="muted">Leverage and interest differ by broker and stock. Type the numbers shown in your app (the screenshot showed 5x and 3.21x). The 15% interest is only an example.</small>
      <div className="scroll"><table className="gd-t">
        <thead><tr><th>If price moves</th><th>Delivery (own money {money(c, plan.cost)})</th><th>Intraday (margin {money(c, plan.imargin)})</th><th>MTF (you pay {money(c, plan.pay)})</th></tr></thead>
        <tbody>{moves.map((mv) => {
          const d = mv / 100, i = ownPct(mv, ilev), t = ownPct(mv, mlev, plan.interest);
          return (<tr key={mv}><td className="mono">{mv > 0 ? "+" : ""}{mv}%</td>
            <td className={`mono ${d >= 0 ? "up" : "down"}`}>{pct(d)}</td>
            <td className={`mono ${i >= 0 ? "up" : "down"}`}>{pct(i)}</td>
            <td className={`mono ${t >= 0 ? "up" : "down"}`}>{pct(t)}</td></tr>);
        })}</tbody>
      </table></div>
      <p className="gd-foot">MTF interest for {months} month(s) is about <b className="mono">{money(c, plan.interest)}</b>, so the stock must rise about <b className="mono">{pct(plan.be, 2)}</b> only to break even. Intraday figures ignore brokerage and taxes and the position must be closed the same day.</p>
    </div>
  );
}

export default function Guide({ market }) {
  const [hold, setHold] = useState("months");
  const [funds, setFunds] = useState("own");
  const [exp, setExp] = useState("new");
  const rec = advise(hold, funds, exp);

  return (
    <div className="stack fade">
      <section className="hero">
        <span className="pill"><BookOpen size={13} style={{ verticalAlign: -2 }} /> Order Guide</span>
        <h1>Delivery, Intraday or MTF? <span className="grad">Pick the right one.</span></h1>
        <p>The same buttons you see in your broker app, explained simply, with a planner that works out quantity, stop-loss and target for you.</p>
      </section>

      <div className="gd-prods">
        {PRODUCTS.map((p) => (
          <article key={p.k} className="gd-prod" style={{ "--c": p.color }}>
            <div className="gd-ph"><span className="gd-ic"><p.icon size={20} /></span><h2>{p.name}</h2></div>
            <span className="gd-tag">{p.tag}</span>
            <div className="gd-fit"><small>Fit for our 3-6 month picks</small><div>{[1, 2, 3].map((n) => <i key={n} className={n <= p.fit ? "on" : ""} />)}</div></div>
            <p><b>Best for:</b> {p.best}</p>
            <p><b>How it works:</b> {p.how}</p>
            <ul className="gd-pro">{p.pros.map((x, i) => <li key={i}>{x}</li>)}</ul>
            <ul className="gd-con">{p.risks.map((x, i) => <li key={i}>{x}</li>)}</ul>
            <p className="gd-when"><b>Use it when:</b> {p.when}</p>
          </article>
        ))}
      </div>

      <div className="card gd-help">
        <h3><CheckCircle2 size={16} /> Which one should I choose?</h3>
        <Choice label="How long will you hold?" value={hold} onChange={setHold} opts={[["day", "Same day"], ["months", "Weeks to months"], ["years", "Years"]]} />
        <Choice label="Whose money?" value={funds} onChange={setFunds} opts={[["own", "My own cash"], ["lev", "I want leverage"]]} />
        <Choice label="Your experience" value={exp} onChange={setExp} opts={[["new", "Beginner"], ["pro", "Experienced"]]} />
        <div className="gd-rec" style={{ "--c": rec.c }}><span>Best choice for you</span><b>{rec.t}</b><p>{rec.why}</p></div>
      </div>

      <Planner market={market} />

      <div className="card">
        <h3><Layers size={16} /> Every button on that screen, in plain words</h3>
        <div className="gd-terms">{TERMS.map(([Icon, t, d]) => (<div key={t}><span><Icon size={15} /></span><b>{t}</b><p>{d}</p></div>))}</div>
      </div>

      <div className="card gd-check">
        <h3><ShieldCheck size={16} /> Check this before you swipe to buy</h3>
        <ul>
          <li>Product is <b>Delivery</b> if you plan to hold for months.</li>
          <li>You used a <b>limit price</b> near the buy zone, not an open market order.</li>
          <li>Stop Loss and Take Profit (GTT) are switched on with the levels above.</li>
          <li>Available cash covers the amount. In your screenshot cash was ₹0.00, so add funds first.</li>
          <li>The amount is money you can afford to lose. Do not borrow (MTF) for your first trades.</li>
          <li>You will not put everything into one stock. Spread it over several.</li>
        </ul>
      </div>

      <div className="card bp-note"><AlertTriangle size={16} /> Educational explainer, not financial advice. Charges, leverage, interest and square-off times differ by broker, so confirm them in your own app before ordering.</div>
    </div>
  );
}
