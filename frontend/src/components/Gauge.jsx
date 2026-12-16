export default function Gauge({ score }) {
  const p = (Math.max(-100, Math.min(100, score)) + 100) / 200;
  const arc = Math.PI * 80;
  const color = score > 15 ? "var(--up)" : score < -15 ? "var(--down)" : "var(--warn)";
  const label = score > 15 ? "Bullish" : score < -15 ? "Bearish" : "Neutral";
  return (
    <div className="gauge">
      <svg viewBox="0 0 200 115">
        <path d="M20 100 A80 80 0 0 1 180 100" className="g-track" />
        <path d="M20 100 A80 80 0 0 1 180 100" className="g-fill" style={{ stroke: color, strokeDasharray: `${p * arc} ${arc}` }} />
      </svg>
      <div className="g-val" style={{ color }}>
        {score > 0 ? "+" : ""}{score}
        <small>{label}</small>
      </div>
    </div>
  );
}
