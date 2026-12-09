import { FLOOR_HEIGHT, HIGH_RISE_M, sideGap, slopeRoad } from './envelope';
import type { Floor, Side } from './envelope';
import type { SectionBar } from './generativeTypes';

const decimal = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
const fmt = (value: number) => decimal.format(value);

export function EnvelopeDiagram({ floors, sides, depth, roadWidth, floorCount, coveragePct = 100, sectionBars, totalHeightM }: {
  floors: Floor[];
  sides: Side[];
  depth: number | null;
  roadWidth: number | null;
  floorCount: number;
  coveragePct?: number;
  sectionBars?: SectionBar[];
  totalHeightM?: number;
}) {
  const height = totalHeightM ?? floorCount * FLOOR_HEIGHT;
  const slope = slopeRoad(sides);
  const roadSide = sides.find(side => side.road && (!slope || side.road.id === slope.id)) ?? sides.find(side => side.road);
  const rearSide = sides.find(side => !side.road);
  const plotDepth = Math.max(12, Math.min(80, depth ?? 30));
  const rearGap = rearSide ? sideGap(rearSide, FLOOR_HEIGHT, height, slope) : (height >= HIGH_RISE_M ? 6 : height <= 9 ? 2 : 3);
  const groundRoadGap = roadSide ? sideGap(roadSide, FLOOR_HEIGHT, height, slope) : rearGap;

  const xBoundary = 104;
  const plotSpanPx = Math.min(205, Math.max(145, plotDepth * 4.5));
  const xScale = plotSpanPx / plotDepth;
  const xRear = xBoundary + plotDepth * xScale;
  const ground = 130;
  const yScale = Math.min(3.2, 102 / Math.max(26, height));

  const effectiveRoadW = roadWidth ?? 0;
  const far = xBoundary - effectiveRoadW * xScale;
  const roadDrawLeft = roadWidth === null ? 18 : Math.max(8, far);
  const slopeMaxH = Math.min(Math.max(26, height + 3), (336 - far) * 2 / xScale);
  const slopeX = far + (slopeMaxH * xScale) / 2;
  const slopeY = ground - slopeMaxH * yScale;
  const highY = ground - HIGH_RISE_M * yScale;

  // Compute full legal buildable span on the ground, then inset symmetrically for coveragePct < 100%.
  const fullLeft = xBoundary + groundRoadGap * xScale;
  const fullRight = xRear - rearGap * xScale;
  const fullSpan = Math.max(0, fullRight - fullLeft);
  const linearScale = Math.sqrt(Math.max(0.1, Math.min(1, coveragePct / 100)));
  const extraPad = (fullSpan * (1 - linearScale)) / 2;
  const shrunkLeft = fullLeft + extraPad;
  const shrunkRight = fullRight - extraPad;

  // Build the true legal envelope cross-section polygon clipped by the 2:1 road slope (MR 55 cl. 44).
  const envelopePath = (() => {
    if (fullSpan <= 4) return '';
    const pts: [number, number][] = [[fullLeft, ground]];
    if (roadSide) {
      const hFront = Math.max(0, Math.min(height, 2 * (effectiveRoadW + groundRoadGap)));
      const hRear = Math.max(0, Math.min(height, 2 * (effectiveRoadW + plotDepth - rearGap)));
      pts.push([fullLeft, ground - hFront * yScale]);
      if (hFront < height && hRear > hFront) {
        const xKnee = Math.min(fullRight, far + (height * xScale) / 2);
        const hKnee = Math.min(height, hRear);
        if (xKnee > fullLeft + 0.5 && xKnee < fullRight - 0.5) {
          pts.push([xKnee, ground - hKnee * yScale]);
        }
      }
      pts.push([fullRight, ground - hRear * yScale]);
    } else {
      pts.push([fullLeft, ground - height * yScale], [fullRight, ground - height * yScale]);
    }
    pts.push([fullRight, ground]);
    return `M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
  })();

  const plates = sectionBars?.length
    ? sectionBars.map((bar, i) => {
      const x = xBoundary + Math.max(0, Math.min(1, bar.x0)) * plotSpanPx;
      const end = xBoundary + Math.max(0, Math.min(1, bar.x1)) * plotSpanPx;
      if (end <= x + 0.8) return null;
      const y = ground - bar.top * yScale;
      const h = Math.max(1.2, (bar.top - bar.base) * yScale - 0.5);
      return <rect key={`${bar.level}-${i}`} x={x} y={y} width={end - x} height={h} rx="1" fill={bar.color} opacity="0.92" />;
    })
    : Array.from({ length: floorCount }, (_, i) => {
      const floor = floors[i];
      if (floor && floor.area <= 0) return null;
      const top = (i + 1) * FLOOR_HEIGHT;
      const gap = roadSide ? sideGap(roadSide, top, height, slope) : rearGap;
      const x = Math.max(shrunkLeft, xBoundary + gap * xScale);
      const end = shrunkRight;
      if (end <= x + 1) return null;
      const y = ground - top * yScale;
      const h = Math.max(1, FLOOR_HEIGHT * yScale - 0.6);
      return <rect key={i} x={x} y={y} width={end - x} height={h} rx="1"
        className={i % 2 ? 'guide-plate guide-plate-alt' : 'guide-plate'} />;
    });

  const roadLabel = roadWidth === null ? 'Width unknown' : `${fmt(roadWidth)} m wide`;

  return (
    <div className="guide-diagram">
      <svg viewBox="0 0 380 164" preserveAspectRatio="xMidYMid meet" role="img"
        aria-label="Cross section of the road, estimated building floors, setbacks, and 2:1 height slope">
        <rect x={roadDrawLeft} y={22} width={Math.max(0, xBoundary - roadDrawLeft)} height={ground - 22} className="guide-road-band" />
        <path d={`M${xBoundary} 20V${ground} M${xRear.toFixed(1)} 20V${ground}`} className="guide-boundary" />
        <path d={`M10 ${ground}H368`} className="guide-ground" />
        {((sectionBars?.length ?? 0) > 0 || coveragePct < 99.5) && envelopePath && (
          <path d={envelopePath} className="guide-envelope-box" />
        )}
        {roadSide && <path d={`M${far.toFixed(1)} ${ground} L${slopeX.toFixed(1)} ${slopeY.toFixed(1)}`} className="guide-slope" />}
        <path d={`M${xBoundary} ${highY.toFixed(1)}H334`} className="guide-highrise" />
        {plates}
        <text x="14" y="16" className="guide-svg-kicker">ROAD</text>
        <text x="14" y="28" className="guide-svg-muted">{roadLabel}</text>
        <text x="339" y={highY + 3} className="guide-svg-danger">{HIGH_RISE_M} m</text>
        <text x={xBoundary} y="149" className="guide-svg-muted">Road gap {fmt(groundRoadGap)} m</text>
        <text x={xRear} y="149" textAnchor="end" className="guide-svg-muted">Rear {fmt(rearGap)} m</text>
      </svg>
    </div>
  );
}
