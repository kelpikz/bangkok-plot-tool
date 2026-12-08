import type { PerfApi } from './index';

// A small overlay with live numbers. It shows jank while you use the map.
export function startHud(api: PerfApi) {
  const box = document.createElement('pre');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;right:8px;bottom:28px;z-index:9;margin:0;padding:6px 8px;border-radius:6px;'
    + 'background:#000c;color:#9f9;font:11px/1.35 ui-monospace,Consolas,monospace;pointer-events:none;white-space:pre';
  document.body.append(box);

  const recent: number[] = [];
  let last = 0;
  const frame = (ts: number) => {
    if (last) recent.push(ts - last);
    if (recent.length > 120) recent.shift();
    last = ts;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  setInterval(() => {
    const sorted = [...recent].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const mean = recent.reduce((a, b) => a + b, 0) / (recent.length || 1);
    api.hud = { fps: 1000 / (mean || 1), p95 };
    const now = performance.now();
    const tasks = api.longTasks.filter(([start]) => start > now - 10000);
    const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
    box.textContent = [
      `FPS        ${api.hud.fps.toFixed(0)}`,
      `frame p95  ${p95.toFixed(1)} ms`,
      `frame max  ${Math.max(0, ...recent).toFixed(0)} ms`,
      `long tasks ${tasks.length} (10 s)`,
      `JS heap    ${(heap / 1048576).toFixed(0)} MB`,
    ].join('\n');
  }, 500);
}
