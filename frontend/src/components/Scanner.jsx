import { useEffect, useState } from "react";
import { Flame, RefreshCw, TrendingDown, TrendingUp, AlertTriangle } from "lucide-react";
import { api } from "../api.js";
import { money, pct, tone } from "../util.js";

function Pick({ r, bull, onPick }) {
  const move = r.expected_move_pct;
  return (
    <button className={`pick ${bull ? "bull" : "bear"}`} onClick={() => onPick(r.symbol)}>
      <div className="pick-top">
        <div>
          <b>{r.name}</b>
          <span className="mono muted">{r.symbol}</span>
        </div>
        <div className="pick-move mono">{move > 0 ? "+" : ""}{move}%</div>
      </div>
      <div className="bar"><i style={{ width: `${r.confidence || 50}%` }} /></div>
      <small className="muted">Confidence {r.confidence ?? "-"}% · {money(r.currency, r.price)}</small>
      <p>{r.reason}</p>
    </button>
  );
}

export default function Scanner({ market, onPick }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [n, setN] = useState(0);

  useEffect(() => {
    let alive = true;
    setData(null);
    setErr(null);
    api.scan(market).then((d) => alive && setData(d)).catch((e) => alive && setErr(e.message));
    return () => { alive = false; };
  }, [market, n]);

  if (err) return (<div className="card err"><AlertTriangle /> {err}<button className="ghost" onClick={() => setN(n + 1)}>Retry</button></div>);

  return (
    <div className="stack fade">
      <section className="hero">
        <span className="pill">Powered by Gemini · full market history</span>
        <h1>See where the market is <span className="grad">heading next</span></h1>
        <p>We read every stock's entire price history, then let AI rank what looks set to rise, fall and trend.</p>
      </section>

      {!data ? (
        <>
          <div className="skeleton" style={{ height: 56 }} />
          <div className="grid3">{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 380 }} />)}</div>
          <p className="muted center">Crunching decades of data and consulting Gemini. First load takes a little while...</p>
        </>
      ) : (
        <>
          <div className="ticker"><div className="track">
            {[...data.table, ...data.table].map((r, i) => (
              <span key={i} className="tick" onClick={() => onPick(r.symbol)}>
                {r.symbol.replace(".NS", "")} <b className={tone(r.ret_1m)}>{pct(r.ret_1m)}</b>
              </span>
            ))}
          </div></div>

          <div className="card mood">
            <span className="mono">AI MARKET MOOD</span>
            <p>{data.mood}</p>
            <button className="ghost" onClick={() => setN(n + 1)} title="Refresh"><RefreshCw size={14} /></button>
          </div>
          {!data.ai_used && <div className="card warn">Gemini unavailable ({data.ai_error}). Showing rule-based technical rankings instead.</div>}

          <div className="grid3">
            <div className="col">
              <h2 className="up"><TrendingUp size={18} /> Likely to go up</h2>
              {data.bullish.map((r) => <Pick key={r.symbol} r={r} bull onPick={onPick} />)}
            </div>
            <div className="col">
              <h2 className="down"><TrendingDown size={18} /> Likely to go down</h2>
              {data.bearish.map((r) => <Pick key={r.symbol} r={r} onPick={onPick} />)}
            </div>
            <div className="col">
              <h2 className="hot"><Flame size={18} /> Trending now</h2>
              {data.trending.map((r) => (
                <button key={r.symbol} className="pick trend" onClick={() => onPick(r.symbol)}>
                  <div className="pick-top"><div><b>{r.name}</b><span className="mono muted">{r.symbol}</span></div>
                    <div className={`mono ${tone(r.ret_1m)}`}>{pct(r.ret_1m)}</div></div>
                  <p>{r.note}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="card">
            <h3>All tracked stocks (ranked by AI-assisted technical score)</h3>
            <div className="scroll"><table>
              <thead><tr><th>Stock</th><th>Price</th><th>1M</th><th>3M</th><th>1Y</th><th>CAGR</th><th>Score</th></tr></thead>
              <tbody>{data.table.map((r) => (
                <tr key={r.symbol} onClick={() => onPick(r.symbol)}>
                  <td><b>{r.name}</b> <span className="mono muted">{r.symbol}</span></td>
                  <td className="mono">{money(r.currency, r.price)}</td>
                  <td className={tone(r.ret_1m)}>{pct(r.ret_1m)}</td>
                  <td className={tone(r.ret_3m)}>{pct(r.ret_3m)}</td>
                  <td className={tone(r.ret_1y)}>{pct(r.ret_1y)}</td>
                  <td className={tone(r.cagr)}>{pct(r.cagr)}</td>
                  <td><span className={`badge ${r.score > 15 ? "bullish" : r.score < -15 ? "bearish" : "neutral"}`}>{r.score}</span></td>
                </tr>
              ))}</tbody>
            </table></div>
          </div>
        </>
      )}
    </div>
  );
}
