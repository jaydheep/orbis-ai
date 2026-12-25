import { useMemo, useState } from "react";
import { Area, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from "recharts";
import { money } from "../util.js";

const RANGES = [["ALL", null], ["10Y", 10], ["5Y", 5], ["1Y", 1], ["6M", 0.5]];
const GREEN = "#2dffb0";
const RED = "#ff4d7a";

// The price line is green when the visible period ended higher than it started and red when it ended lower.
// The projection is green when it points up from today's price and red when it points down.
export default function Chart({ history, forecast, currency }) {
  const [range, setRange] = useState("ALL");
  const [log, setLog] = useState(false);

  const { data, up, fcUp } = useMemo(() => {
    const yrs = RANGES.find((r) => r[0] === range)[1];
    let h = history;
    if (yrs) {
      const cut = new Date(history[history.length - 1].d);
      cut.setDate(cut.getDate() - yrs * 365);
      const cs = cut.toISOString().slice(0, 10);
      h = history.filter((p) => p.d >= cs);
    }
    const last = h[h.length - 1];
    const joined = h.map((p, i) => (i === h.length - 1 ? { ...p, f: p.c, band: [p.c, p.c] } : p));
    const fc = forecast.map((p) => ({ d: p.d, f: p.f, band: [p.lo, p.hi] }));
    return {
      data: last ? [...joined, ...fc] : joined,
      up: h.length > 1 ? h[h.length - 1].c >= h[0].c : true,
      fcUp: fc.length && last ? fc[fc.length - 1].f >= last.c : true,
    };
  }, [history, forecast, range]);

  const col = up ? GREEN : RED;
  const fcol = fcUp ? GREEN : RED;

  return (
    <div className="card chart-card">
      <div className="chart-head">
        <h3>Full price history + 90-day projection <span className={`badge ${up ? "bullish" : "bearish"}`}>{up ? "rising" : "falling"} in this period</span></h3>
        <div className="range">
          {RANGES.map(([k]) => (
            <button key={k} className={range === k ? "on" : ""} onClick={() => setRange(k)}>{k}</button>
          ))}
          <button className={log ? "on" : ""} onClick={() => setLog(!log)}>LOG</button>
        </div>
      </div>
      <div style={{ height: 380 }}>
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="gp" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={col} stopOpacity={0.5} />
                <stop offset="100%" stopColor={col} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="rgba(255,255,255,.05)" vertical={false} />
            <XAxis dataKey="d" tickFormatter={(d) => d.slice(0, 4)} minTickGap={50} stroke="#6b7194" tickLine={false} />
            <YAxis
              scale={log ? "log" : "auto"}
              domain={log ? ["auto", "auto"] : [0, "auto"]}
              allowDataOverflow
              tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : Math.round(v))}
              stroke="#6b7194" tickLine={false} axisLine={false} width={52}
            />
            <Tooltip
              contentStyle={{ background: "rgba(10,12,28,.92)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 12 }}
              labelStyle={{ color: "#9aa0c3" }}
              formatter={(v, n) => (n === "band" ? [`${money(currency, v[0])} - ${money(currency, v[1])}`, "Range"] : [money(currency, v), n === "c" ? "Price" : "Projection"])}
            />
            <Area type="monotone" dataKey="c" stroke={col} strokeWidth={2} fill="url(#gp)" dot={false} isAnimationActive={false} />
            <Area type="monotone" dataKey="band" stroke="none" fill={fcol} fillOpacity={0.16} isAnimationActive={false} />
            <Line type="monotone" dataKey="f" stroke={fcol} strokeWidth={2} strokeDasharray="6 5" dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
