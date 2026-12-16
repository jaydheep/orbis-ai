export const money = (cur, v) =>
  v == null
    ? "-"
    : (cur === "INR" ? "₹" : "$") + Number(v).toLocaleString(cur === "INR" ? "en-IN" : "en-US", { maximumFractionDigits: 2 });

export const pct = (v, d = 1) => (v == null ? "-" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(d)}%`);

export const tone = (v) => (v == null ? "" : v >= 0 ? "up" : "down");
