import { useEffect, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Radio } from "lucide-react";
import { api } from "../api.js";
import { money, pct } from "../util.js";
import "../livestrip.css";

// Fetches live prices every minute and remembers which way each price moved since the previous check (for the red/green flash).
export function useQuotes(symbols, every = 60000) {
  const [q, setQ] = useState({});
  const key = symbols.join(",");
  useEffect(() => {
    if (!key) return undefined;
    let on = true;
    const load = async () => {
      try {
        const r = await api.quote(key);
        if (!on) return;
        setQ((cur) => {
          const next = { ...cur };
          for (const x of r.quotes) {
            const old = cur[x.symbol];
            const moved = old && x.price !== old.price;
            next[x.symbol] = { ...x, dir: moved ? (x.price > old.price ? "up" : "down") : old?.dir, tick: moved ? (old.tick || 0) + 1 : old?.tick || 0 };
          }
          return next;
        });
      } catch { /* keep the last values */ }
    };
    load();
    const t = setInterval(load, every);
    return () => { on = false; clearInterval(t); };
  }, [key, every]);
  return q;
}

// A live price bar: green while the price is above yesterday's close, red while it is below, and a quick flash on every move.
export default function LiveStrip({ symbol }) {
  const q = useQuotes([symbol])[symbol];
  if (!q) return <div className="ls ls-wait"><Radio size={14} /> Getting the live price...</div>;
  const up = q.change_pct >= 0;
  return (
    <div className={`ls ${up ? "up" : "down"}`}>
      <div className="ls-l"><span className="ls-dot" /><span className="mono ls-sym">{symbol}</span><small>Live price, checked every minute</small></div>
      <div key={q.tick} className={`ls-px mono ${q.dir ? `flash-${q.dir}` : ""}`}>{money(q.currency, q.price)}</div>
      <div className="ls-ch mono">
        {up ? <ArrowUpRight size={20} /> : <ArrowDownRight size={20} />}
        <b>{pct(q.change_pct, 2)}</b>
        <span>{up ? "+" : "−"}{money(q.currency, Math.abs(q.change))} today</span>
      </div>
      <small className="ls-t">{new Date(q.fetched).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</small>
    </div>
  );
}
