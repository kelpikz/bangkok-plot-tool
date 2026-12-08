/**
 * Browser-compatible road frontage width lookup using Turf.js and RBush.
 *
 * Works in browser (ES module / bundler / import map) and Node without Node-only APIs.
 * Matches a user-marked plot frontage edge to the facing BMA ROAD_BMA polyline and
 * measures the DOL public-way polygon width (BMA_Property2566 layer 7) across 3 transects.
 */
import * as turf from '@turf/turf';
import RBush from 'rbush';

const METERS_PER_DEG_LAT = 111320;
const INVALID_WIDTH_MAX = 100;
const DISAGREE_THRESHOLD_M = 2.0;

function metersPerDegLon(lat) {
  return METERS_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
}

function toLocalMeters(coord, refLon, refLat) {
  return [
    (coord[0] - refLon) * metersPerDegLon(refLat),
    (coord[1] - refLat) * METERS_PER_DEG_LAT,
  ];
}

function fromLocalMeters(x, y, refLon, refLat) {
  return [
    refLon + x / metersPerDegLon(refLat),
    refLat + y / METERS_PER_DEG_LAT,
  ];
}

function expandBbox([minX, minY, maxX, maxY], padMeters, refLat) {
  const dLon = padMeters / metersPerDegLon(refLat);
  const dLat = padMeters / METERS_PER_DEG_LAT;
  return {
    minX: minX - dLon,
    minY: minY - dLat,
    maxX: maxX + dLon,
    maxY: maxY + dLat,
  };
}

function bboxItem(feature, extra) {
  const [minX, minY, maxX, maxY] = turf.bbox(feature);
  return { minX, minY, maxX, maxY, feature, ...extra };
}

function splitLines(feature) {
  const g = feature?.geometry;
  if (!g) return [];
  if (g.type === 'LineString' && g.coordinates.length >= 2) {
    return [g.coordinates];
  }
  if (g.type === 'MultiLineString') {
    return g.coordinates.filter((coords) => coords.length >= 2);
  }
  return [];
}

/**
 * Normalize a user-supplied frontage edge into a 2+ point coordinate array.
 * Accepts:
 *  - GeoJSON Feature<LineString> or LineString geometry
 *  - [[lon1, lat1], [lon2, lat2], ...]
 *  - integer edge index into plot's outer ring
 */
export function normalizeFrontageEdge(plot, frontageEdge) {
  if (typeof frontageEdge === 'number' && Number.isInteger(frontageEdge)) {
    const ring = plot?.geometry?.type === 'Polygon'
      ? plot.geometry.coordinates[0]
      : plot?.geometry?.coordinates?.[0]?.[0];
    if (!ring || frontageEdge < 0 || frontageEdge >= ring.length - 1) {
      throw new Error(`Invalid frontage edge index: ${frontageEdge}`);
    }
    return [ring[frontageEdge], ring[frontageEdge + 1]];
  }
  if (Array.isArray(frontageEdge) && frontageEdge.length >= 2 && Array.isArray(frontageEdge[0])) {
    return frontageEdge;
  }
  if (frontageEdge?.type === 'Feature' && frontageEdge.geometry?.type === 'LineString') {
    return frontageEdge.geometry.coordinates;
  }
  if (frontageEdge?.type === 'LineString' && Array.isArray(frontageEdge.coordinates)) {
    return frontageEdge.coordinates;
  }
  throw new Error('frontageEdge must be a LineString feature/geometry, coordinate pair, or edge index.');
}

/**
 * Build RBush spatial indices for BMA road polylines and BMA_Property2566/7 public-way polygons.
 *
 * @param {Array<{layerId:number, label:string, collection:GeoJSON.FeatureCollection}>} roadSources
 * @param {GeoJSON.FeatureCollection} publicWayCollection
 */
export function buildRoadIndex(roadSources, publicWayCollection) {
  const roadItems = [];
  for (const src of roadSources) {
    const features = src?.collection?.features || [];
    for (const feature of features) {
      const parts = splitLines(feature);
      if (!parts.length) continue;
      roadItems.push(
        bboxItem(feature, {
          layerId: src.layerId,
          sourceLabel: src.label,
          parts,
        })
      );
    }
  }
  const roadTree = new RBush();
  roadTree.load(roadItems);

  const pwItems = [];
  for (const feature of publicWayCollection?.features || []) {
    const t = feature?.geometry?.type;
    if (t !== 'Polygon' && t !== 'MultiPolygon') continue;
    const pbwType = String(feature?.properties?.PBW_TYPE ?? '');
    if (pbwType !== '1') continue;
    pwItems.push(bboxItem(feature, {}));
  }
  const publicWayTree = new RBush();
  publicWayTree.load(pwItems);

  return {
    roadTree,
    publicWayTree,
    roadCount: roadItems.length,
    publicWayCount: pwItems.length,
  };
}

function isValidRoadWidth(w) {
  return typeof w === 'number' && Number.isFinite(w) && w > 0 && w <= INVALID_WIDTH_MAX;
}

/**
 * Find outward unit normal (in local meter space) of the frontage edge away from plot interior.
 */
function outwardNormal(edgeCoords, plot, refLon, refLat) {
  const a = toLocalMeters(edgeCoords[0], refLon, refLat);
  const b = toLocalMeters(edgeCoords[edgeCoords.length - 1], refLon, refLat);
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const tx = dx / len;
  const ty = dy / len;
  const n1 = [-ty, tx];
  const n2 = [ty, -tx];
  const midM = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

  const probe1 = turf.point(fromLocalMeters(midM[0] + n1[0], midM[1] + n1[1], refLon, refLat));
  const probe2 = turf.point(fromLocalMeters(midM[0] + n2[0], midM[1] + n2[1], refLon, refLat));
  const in1 = turf.booleanPointInPolygon(probe1, plot);
  const in2 = turf.booleanPointInPolygon(probe2, plot);

  let outN = n1;
  if (in1 && !in2) outN = n2;
  else if (!in1 && in2) outN = n1;
  else {
    const c = turf.centroid(plot).geometry.coordinates;
    const cm = toLocalMeters(c, refLon, refLat);
    const vx = midM[0] - cm[0];
    const vy = midM[1] - cm[1];
    outN = vx * n1[0] + vy * n1[1] >= 0 ? n1 : n2;
  }
  return { midM, tangent: [tx, ty], outward: outN };
}

/**
 * Project point M onto polyline parts in local meter space; returns nearest point, distance, and local tangent.
 */
function nearestOnPolyline(ptM, parts, refLon, refLat) {
  let best = null;
  for (const part of parts) {
    const ptsM = part.map((c) => toLocalMeters(c, refLon, refLat));
    for (let i = 0; i < ptsM.length - 1; i++) {
      const [x1, y1] = ptsM[i];
      const [x2, y2] = ptsM[i + 1];
      const dx = x2 - x1;
      const dy = y2 - y1;
      const segLenSq = dx * dx + dy * dy;
      if (segLenSq === 0) continue;
      let t = ((ptM[0] - x1) * dx + (ptM[1] - y1) * dy) / segLenSq;
      t = Math.max(0, Math.min(1, t));
      const px = x1 + t * dx;
      const py = y1 + t * dy;
      const dist = Math.hypot(ptM[0] - px, ptM[1] - py);
      if (!best || dist < best.dist) {
        const segLen = Math.sqrt(segLenSq);
        best = {
          dist,
          pointM: [px, py],
          tangent: [dx / segLen, dy / segLen],
          partMeters: ptsM,
          segIndex: i,
          segT: t,
        };
      }
    }
  }
  return best;
}

/**
 * Sample up to 3 points along the matched road polyline part around the nearest point to frontage.
 */
function roadSamplePoints(match, offsetsM = [-15, 0, 15]) {
  const pts = match.partMeters;
  const cum = [0];
  for (let i = 0; i < pts.length - 1; i++) {
    cum.push(cum[i] + Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]));
  }
  const totalLen = cum[cum.length - 1];
  if (totalLen < 1) {
    return [{ ptM: match.pointM, tangent: match.tangent }];
  }
  const sBase =
    cum[match.segIndex] +
    match.segT * (cum[match.segIndex + 1] - cum[match.segIndex]);

  const samples = [];
  for (const off of offsetsM) {
    const s = Math.max(2, Math.min(totalLen - 2, sBase + off));
    let idx = 0;
    while (idx < cum.length - 2 && cum[idx + 1] < s) idx++;
    const span = cum[idx + 1] - cum[idx];
    const u = span > 0 ? (s - cum[idx]) / span : 0;
    const x = pts[idx][0] + u * (pts[idx + 1][0] - pts[idx][0]);
    const y = pts[idx][1] + u * (pts[idx + 1][1] - pts[idx][1]);
    const dx = pts[idx + 1][0] - pts[idx][0];
    const dy = pts[idx + 1][1] - pts[idx][1];
    const len = Math.hypot(dx, dy) || 1;
    samples.push({ ptM: [x, y], tangent: [dx / len, dy / len] });
  }
  return samples;
}

/**
 * Measure public-way polygon width across a single perpendicular transect using Turf lineIntersect.
 */
function measureSingleTransect(ptM, tangent, publicWayTree, refLon, refLat, maxHalfM = 150) {
  const nx = -tangent[1];
  const ny = tangent[0];
  const pStart = fromLocalMeters(ptM[0] - maxHalfM * nx, ptM[1] - maxHalfM * ny, refLon, refLat);
  const pEnd = fromLocalMeters(ptM[0] + maxHalfM * nx, ptM[1] + maxHalfM * ny, refLon, refLat);
  const transectLine = turf.lineString([pStart, pEnd]);
  const [minX, minY, maxX, maxY] = turf.bbox(transectLine);

  const candidates = publicWayTree.search({ minX, minY, maxX, maxY });
  if (!candidates.length) return null;

  const intervals = [];
  for (const item of candidates) {
    const hits = turf.lineIntersect(transectLine, item.feature);
    if (!hits.features.length) continue;

    // Collect signed offsets along the transect normal (plus endpoints in case transect starts/ends inside)
    const sVals = [-maxHalfM, maxHalfM];
    for (const f of hits.features) {
      const m = toLocalMeters(f.geometry.coordinates, refLon, refLat);
      const s = (m[0] - ptM[0]) * nx + (m[1] - ptM[1]) * ny;
      sVals.push(s);
    }
    sVals.sort((a, b) => a - b);

    // Deduplicate near-identical crossings, then test interval midpoints inside polygon
    const uniq = [sVals[0]];
    for (let i = 1; i < sVals.length; i++) {
      if (sVals[i] - uniq[uniq.length - 1] > 0.02) uniq.push(sVals[i]);
    }
    for (let i = 0; i < uniq.length - 1; i++) {
      const sMid = 0.5 * (uniq[i] + uniq[i + 1]);
      if (uniq[i + 1] - uniq[i] < 0.05) continue;
      const midPt = turf.point(
        fromLocalMeters(ptM[0] + sMid * nx, ptM[1] + sMid * ny, refLon, refLat)
      );
      if (turf.booleanPointInPolygon(midPt, item.feature)) {
        intervals.push([uniq[i], uniq[i + 1]]);
      }
    }
  }

  if (!intervals.length) return null;

  // Merge overlapping intervals from adjacent DOL map-sheet polygons
  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [intervals[0].slice()];
  for (let i = 1; i < intervals.length; i++) {
    const prev = merged[merged.length - 1];
    if (intervals[i][0] <= prev[1] + 0.1) {
      prev[1] = Math.max(prev[1], intervals[i][1]);
    } else {
      merged.push(intervals[i].slice());
    }
  }

  // Pick interval containing or within 6 m of the road centerline
  const near = merged
    .map((iv, idx) => ({
      idx,
      lo: iv[0],
      hi: iv[1],
      dist0: iv[0] <= 0 && iv[1] >= 0 ? 0 : Math.min(Math.abs(iv[0]), Math.abs(iv[1])),
    }))
    .filter((iv) => iv.dist0 <= 6.0);

  if (!near.length) return null;
  near.sort((a, b) => a.dist0 - b.dist0 || (b.hi - b.lo) - (a.hi - a.lo));
  const primaryIdx = near[0].idx;

  // Bridge narrow median gaps <= 8.5 m within the same road corridor
  let lo = merged[primaryIdx][0];
  let hi = merged[primaryIdx][1];
  for (let j = primaryIdx - 1; j >= 0 && lo - merged[j][1] <= 8.5; j--) {
    lo = merged[j][0];
  }
  for (let j = primaryIdx + 1; j < merged.length && merged[j][0] - hi <= 8.5; j++) {
    hi = merged[j][1];
  }
  return hi - lo;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

/**
 * Look up facing road width and measured DOL public-way width for a plot frontage edge.
 *
 * @param {GeoJSON.Feature<GeoJSON.Polygon>} plot
 * @param {GeoJSON.Feature<GeoJSON.LineString>|GeoJSON.LineString|number[][]|number} frontageEdge
 * @param {ReturnType<typeof buildRoadIndex>} index
 * @param {object} [options]
 */
export function lookupRoadFrontage(plot, frontageEdge, index, options = {}) {
  const t0 = performance.now();
  const maxSearchM = options.maxSearchM ?? 160;
  const edgeCoords = normalizeFrontageEdge(plot, frontageEdge);
  const edgeLine = turf.lineString(edgeCoords);
  const midCoord = turf.along(edgeLine, turf.length(edgeLine, { units: 'meters' }) / 2, {
    units: 'meters',
  }).geometry.coordinates;
  const [refLon, refLat] = midCoord;

  const { midM, tangent: edgeTan, outward } = outwardNormal(edgeCoords, plot, refLon, refLat);
  const searchBox = expandBbox(turf.bbox(edgeLine), maxSearchM, refLat);
  const candidates = index.roadTree.search(searchBox);

  if (!candidates.length) {
    return {
      roadWidth: null,
      measuredPublicWayWidth: null,
      sourceLabel: 'None',
      warning: 'No BMA road segment found near the marked frontage edge.',
      warnings: ['No BMA road segment found near the marked frontage edge.'],
      lookupMs: Number((performance.now() - t0).toFixed(2)),
    };
  }

  const scored = candidates.map((item) => {
    const match = nearestOnPolyline(midM, item.parts, refLon, refLat);
    const vx = match.pointM[0] - midM[0];
    const vy = match.pointM[1] - midM[1];
    const vLen = Math.hypot(vx, vy) || 1;
    const outwardDot = (vx * outward[0] + vy * outward[1]) / vLen;
    const cosAngle = Math.min(
      1,
      Math.abs(edgeTan[0] * match.tangent[0] + edgeTan[1] * match.tangent[1])
    );
    const angleDeg = (Math.acos(cosAngle) * 180) / Math.PI;
    const rawW = item.feature.properties?.ROAD_WIDTH ?? null;
    const validW = isValidRoadWidth(rawW);

    // Lower score = better match. Penalize behind-plot roads and perpendicular side streets.
    const behindPenalty = outwardDot < -0.2 ? 90 : 0;
    const anglePenalty = 0.6 * angleDeg;
    const score = match.dist + anglePenalty + behindPenalty;

    return {
      item,
      match,
      angleDeg,
      outwardDot,
      rawW,
      validW,
      score,
    };
  });

  scored.sort((a, b) => {
    if (Math.abs(a.score - b.score) <= 4.0) {
      if (a.validW !== b.validW) return a.validW ? -1 : 1;
      if (a.item.layerId !== b.item.layerId) return a.item.layerId - b.item.layerId;
    }
    return a.score - b.score;
  });

  const best = scored[0];
  const props = best.item.feature.properties || {};
  const rawRoadWidth = props.ROAD_WIDTH;
  const roadWidth = isValidRoadWidth(rawRoadWidth) ? Number(rawRoadWidth) : null;

  // Detect conflicting co-located duplicate polylines (e.g., district boundary roads)
  const colocated = scored.filter(
    (s) =>
      s !== best &&
      Math.abs(s.match.dist - best.match.dist) <= 5.0 &&
      s.angleDeg <= 25 &&
      (s.item.feature.properties?.ROAD_NAME || '') === (props.ROAD_NAME || '')
  );
  const conflictingDup = colocated.find(
    (s) => s.validW && roadWidth !== null && Math.abs(s.rawW - roadWidth) > DISAGREE_THRESHOLD_M
  );

  // Measure public-way width across 3 perpendicular transects
  const samples = roadSamplePoints(best.match);
  const transectWidths = [];
  for (const s of samples) {
    const w = measureSingleTransect(s.ptM, s.tangent, index.publicWayTree, refLon, refLat);
    if (w !== null) transectWidths.push(Number(w.toFixed(2)));
  }
  const measuredPublicWayWidth = transectWidths.length
    ? Number(median(transectWidths).toFixed(2))
    : null;

  const warnings = [];
  if (rawRoadWidth == null) {
    warnings.push('BMA ROAD_WIDTH is missing (null); user must verify and enter road width.');
  } else if (!isValidRoadWidth(rawRoadWidth)) {
    warnings.push(`BMA ROAD_WIDTH (${rawRoadWidth} m) is invalid; user must verify and enter road width.`);
  }
  if (measuredPublicWayWidth === null) {
    warnings.push('No DOL public-way polygon covers this road segment; cannot cross-check ROAD_WIDTH.');
  }
  if (
    roadWidth !== null &&
    measuredPublicWayWidth !== null &&
    Math.abs(roadWidth - measuredPublicWayWidth) > DISAGREE_THRESHOLD_M
  ) {
    warnings.push(
      `Discrepancy > 2 m: ROAD_WIDTH=${roadWidth} m vs DOL public-way=${measuredPublicWayWidth} m (diff ${(measuredPublicWayWidth - roadWidth).toFixed(2)} m).`
    );
  }
  if (conflictingDup) {
    warnings.push(
      `Duplicate district-boundary road record disagrees: ${conflictingDup.item.feature.properties?.DISTRICT_NAME} reports ${conflictingDup.rawW} m.`
    );
  }

  const diffM =
    roadWidth !== null && measuredPublicWayWidth !== null
      ? Number((measuredPublicWayWidth - roadWidth).toFixed(2))
      : null;

  return {
    roadName: props.ROAD_NAME || null,
    districtName: props.DISTRICT_NAME || null,
    layerId: best.item.layerId,
    objectId: props.OBJECTID ?? null,
    roadWidth,
    rawRoadWidth: rawRoadWidth ?? null,
    measuredPublicWayWidth,
    diffM,
    transectWidthsM: transectWidths,
    surfaceWidth: props.SURFACE_WIDTH ?? null,
    roadLane: props.ROAD_LANE ?? null,
    distanceToRoadM: Number(best.match.dist.toFixed(2)),
    angleDiffDeg: Number(best.angleDeg.toFixed(1)),
    sourceLabel: `${best.item.sourceLabel} + BMA_Property2566 layer 7 (DOL map sheets)`,
    warning: warnings.length ? warnings.join(' ') : null,
    warnings,
    lookupMs: Number((performance.now() - t0).toFixed(2)),
  };
}
