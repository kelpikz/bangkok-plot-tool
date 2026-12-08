export function quantile(values, q) {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const low = Math.floor(pos);
  const high = Math.ceil(pos);
  return sorted[low] + (sorted[high] - sorted[low]) * (pos - low);
}

export function summarize(values) {
  const v = values.filter(x => Number.isFinite(x));
  if (!v.length) return null;
  const q1 = quantile(v, 0.25);
  const q3 = quantile(v, 0.75);
  return { n: v.length, median: quantile(v, 0.5), min: Math.min(...v), max: Math.max(...v), q1, q3, iqr: q3 - q1 };
}

export function mean(values) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN;
}

// Turn per-repetition metric objects into { name: summary }.
export function summarizeReps(reps) {
  const names = new Set(reps.flatMap(r => Object.keys(r.metrics)));
  const out = {};
  for (const name of names) {
    const s = summarize(reps.map(r => r.metrics[name]));
    if (s) out[name] = s;
  }
  return out;
}
