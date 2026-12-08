"""Cross-check georeferenced 90-day draft PDF against BMA vector polygons (EPSG:32647).

Task A.3:
  (a) Boundary offset between PDF colour-class edges and vector boundaries (median, p90 in metres).
  (b) 200 random points in the central Bangkok window: PDF colour class vs vector zone code agreement %.
  (c) Save overlay PNG (vector outlines on georeferenced PDF) and diagnostic plots.

Run: python -I analyze_crosscheck.py
"""
from __future__ import annotations

import collections
import json
import pathlib
import sys
import numpy as np
from PIL import Image, ImageDraw
from shapely import STRtree, make_valid
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon, box, shape
from shapely.ops import unary_union

sys.stdout.reconfigure(encoding="utf-8")
Image.MAX_IMAGE_PIXELS = 250_000_000

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

# Official RGB swatches measured directly from the PDF legend (400 dpi raster)
LEGEND_CLASSES: list[tuple[str, str, tuple[int, int, int]]] = [
    ("YELLOW", "Low-density residential (ย.1-ย.5)", (255, 255, 0)),
    ("ORANGE", "Medium-density residential (ย.6-ย.10)", (255, 127, 0)),
    ("BROWN", "High-density residential (ย.11-ย.15)", (184, 115, 92)),
    ("RED", "Commercial (พ.1-พ.8)", (255, 0, 63)),
    ("PURPLE", "Industrial (อ.1-อ.2)", (149, 0, 149)),
    ("MAGENTA", "Warehouse (อ.3)", (255, 0, 191)),
    ("GREEN", "Rural & agricultural (ก.1-ก.2, อก.)", (0, 221, 55)),
    ("BLUE", "Institutional & public (ส.)", (0, 110, 221)),
]
CLASS_NAMES = ["WHITE"] + [c[0] for c in LEGEND_CLASSES]
CLASS_RGB = np.array([(255, 255, 255)] + [c[2] for c in LEGEND_CLASSES], dtype=np.float32)

# Map vector GROUP_BLOC to expected PDF legend colour class
GROUP_TO_CLASS: dict[str, str] = {
    "ย.1": "YELLOW", "ย.2": "YELLOW", "ย.3": "YELLOW", "ย.4": "YELLOW", "ย.5": "YELLOW",
    "ย.6": "ORANGE", "ย.7": "ORANGE", "ย.8": "ORANGE", "ย.9": "ORANGE", "ย.10": "ORANGE",
    "ย.11": "BROWN", "ย.12": "BROWN", "ย.13": "BROWN", "ย.14": "BROWN", "ย.15": "BROWN",
    "พ.1": "RED", "พ.2": "RED", "พ.3": "RED", "พ.4": "RED",
    "พ.5": "RED", "พ.6": "RED", "พ.7": "RED", "พ.8": "RED",
    "อ.1": "PURPLE", "อ.2": "PURPLE", "อ.3": "MAGENTA",
    "ก.1": "GREEN", "ก.2": "GREEN", "อก.": "GREEN",
    "ส.": "BLUE",
    "ทห.": "WHITE", "ขก.": "WHITE",
    "ถนน": "WHITE", "ถนนเดิมขยาย": "WHITE", "ถนนโครงการ": "WHITE",
    "ทางรถไฟ": "WHITE", "น้ำ": "WHITE",
}

OVERLAY_OUTLINE_CLASSES = {
    "YELLOW", "ORANGE", "BROWN", "RED", "PURPLE", "MAGENTA", "GREEN", "BLUE"
}


def classify_pdf_pixels(rgb: np.ndarray, max_rgb_dist: float = 42.0) -> tuple[np.ndarray, np.ndarray]:
    """Classify pixels near exact legend RGB swatches; inpaint dark ink and anti-aliased edge pixels.

    Returns (raw_labels, clean_labels) where raw_labels uses -1 for ink/anti-aliased pixels
    and clean_labels fills them by iterative 8-neighbor majority vote from pure zone fills.
    """
    h, w, _ = rgb.shape
    f = rgb.astype(np.float32)
    sat = f.max(axis=2) - f.min(axis=2)

    # Distance from each pixel to all 9 official legend swatches (0=WHITE, 1..8=zone colours)
    dists = np.linalg.norm(f[:, :, None, :] - CLASS_RGB[None, None, :, :], axis=3)
    nearest = np.argmin(dists, axis=2).astype(np.int16)
    min_dist = np.min(dists, axis=2)

    labels = np.where(min_dist <= max_rgb_dist, nearest, np.int16(-1))
    # Prevent warm-grey JPEG/anti-aliased text halos (low sat or B>=G) from being labeled BROWN (id=3)
    brown_id = CLASS_NAMES.index("BROWN")
    bad_brown = (labels == brown_id) & ((sat < 60.0) | ((f[:, :, 1] - f[:, :, 2]) < 10.0))
    labels[bad_brown] = -1

    # Drop isolated 1-px ClearType subpixel text fringes (chromatic pixel with <3 matching 8-neighbors)
    pad_l = np.pad(labels, 1, mode="constant", constant_values=-1)
    same_nbrs = np.zeros((h, w), dtype=np.int16)
    for dr in (-1, 0, 1):
        for dc in (-1, 0, 1):
            if dr == 0 and dc == 0:
                continue
            same_nbrs += (pad_l[1 + dr:1 + dr + h, 1 + dc:1 + dc + w] == labels)
    labels[(labels > 0) & (same_nbrs < 3)] = -1

    raw_labels = labels.copy()

    # Inpaint ink / anti-aliased pixels (-1) from surrounding pure zone/white fill pixels
    clean = labels.copy()
    num_cls = len(CLASS_NAMES)
    for _ in range(15):
        unknown = clean == -1
        if not unknown.any():
            break
        padded = np.pad(clean, 1, mode="constant", constant_values=-1)
        counts = np.zeros((num_cls, h, w), dtype=np.int16)
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                if dr == 0 and dc == 0:
                    continue
                nbr = padded[1 + dr:1 + dr + h, 1 + dc:1 + dc + w]
                for cls_id in range(num_cls):
                    counts[cls_id] += (nbr == cls_id)
        total_known = counts.sum(axis=0)
        fill_mask = unknown & (total_known > 0)
        if not fill_mask.any():
            break
        best = np.argmax(counts, axis=0).astype(np.int16)
        clean[fill_mask] = best[fill_mask]

    clean[clean == -1] = 0
    return raw_labels, clean


def extract_raster_edge_points(clean_labels: np.ndarray, emin: float, nmax: float, res_m: float) -> np.ndarray:
    """Return Nx2 UTM coordinates of pixel interfaces where colour class changes."""
    # Horizontal interfaces between col c and c+1 (placed at edge x = emin + (c+1)*res_m, y = nmax - (r+0.5)*res_m)
    h_diff = clean_labels[:, :-1] != clean_labels[:, 1:]
    hr, hc = np.where(h_diff)
    hx = emin + (hc + 1.0) * res_m
    hy = nmax - (hr + 0.5) * res_m

    # Vertical interfaces between row r and r+1 (placed at x = emin + (c+0.5)*res_m, y = nmax - (r+1)*res_m)
    v_diff = clean_labels[:-1, :] != clean_labels[1:, :]
    vr, vc = np.where(v_diff)
    vx = emin + (vc + 0.5) * res_m
    vy = nmax - (vr + 1.0) * res_m

    xs = np.concatenate([hx, vx])
    ys = np.concatenate([hy, vy])
    return np.column_stack([xs, ys])


def sample_lines(geom, step_m: float = 25.0) -> list[Point]:
    pts: list[Point] = []
    if geom.is_empty:
        return pts
    if isinstance(geom, (LineString,)):
        lines = [geom]
    elif isinstance(geom, (MultiLineString,)):
        lines = list(geom.geoms)
    else:
        lines = [g for g in getattr(geom, "geoms", []) if isinstance(g, (LineString, MultiLineString))]
        flat: list[LineString] = []
        for g in lines:
            if isinstance(g, LineString):
                flat.append(g)
            else:
                flat.extend(g.geoms)
        lines = flat
    for ln in lines:
        L = ln.length
        if L <= 0:
            continue
        n_pts = max(1, int(L // step_m))
        for k in range(n_pts + 1):
            d = min(L, k * step_m + 0.5 * step_m)
            if d < L:
                pts.append(ln.interpolate(d))
    return pts


def extract_boundary(geom) -> object:
    if geom.is_empty:
        return MultiLineString()
    if isinstance(geom, Polygon):
        return geom.boundary
    if isinstance(geom, MultiPolygon):
        return unary_union([p.boundary for p in geom.geoms])
    parts = [p.boundary for p in getattr(geom, "geoms", []) if isinstance(p, (Polygon, MultiPolygon))]
    return unary_union(parts) if parts else MultiLineString()


def main() -> None:
    meta = json.loads((DATA_DIR / "georef_meta.json").read_text(encoding="utf-8"))
    emin, nmin, emax, nmax = meta["window_utm"]
    res_m = float(meta["out_res_m"])
    win_box = box(emin, nmin, emax, nmax)

    rgb = np.asarray(Image.open(DATA_DIR / "central_bkk_georef.png").convert("RGB"))
    h, w, _ = rgb.shape
    print(f"Loaded georeferenced window: {w}x{h} at {res_m} m/px")

    # 1. Classify PDF pixels & save diagnostic segmentation visual
    raw_labels, clean_labels = classify_pdf_pixels(rgb)
    ink_frac = float((raw_labels == -1).mean())
    print(f"Ink/anti-aliased pixel fraction: {ink_frac * 100:.2f}%")
    seg_rgb = CLASS_RGB[clean_labels].astype(np.uint8)
    (DATA_DIR / "inspect").mkdir(exist_ok=True)
    Image.fromarray(seg_rgb).save(DATA_DIR / "inspect" / "pdf_segmented_classes.png")

    # 2. Load and clip vector polygons inside window (keep 20 m interior margin from window frame
    #    so window frame clip edges are not treated as zone boundaries)
    fc = json.loads((DATA_DIR / "draft90_landuse_32647.geojson").read_text(encoding="utf-8"))
    win_features: list[dict] = []
    invalid_count = 0
    for feat in fc["features"]:
        props = feat["properties"]
        gb = props.get("GROUP_BLOC", "")
        g = shape(feat["geometry"])
        if not g.is_valid:
            invalid_count += 1
            g = make_valid(g)
        if not g.intersects(win_box):
            continue
        gi = g.intersection(win_box)
        if gi.is_empty or gi.area <= 0:
            continue
        win_features.append({
            "fid": props.get("FID"),
            "group": gb,
            "block": props.get("BLOCK_CODE") or "",
            "pdf_class": GROUP_TO_CLASS.get(gb, "WHITE"),
            "geom": gi,
        })

    print(f"Clipped {len(win_features)} features in window (total invalid geometries fixed across city: {invalid_count})")

    # Build vector colour-class unions (dissolving polygons of same PDF colour class)
    # Exclude window outer boundary by clipping boundary segments to interior box (inset 15 m)
    interior_box = box(emin + 15.0, nmin + 15.0, emax - 15.0, nmax - 15.0)
    by_class: dict[str, list] = collections.defaultdict(list)
    for wf in win_features:
        by_class[wf["pdf_class"]].append(wf["geom"])
    class_unions = {cls: unary_union(geoms) for cls, geoms in by_class.items()}

    # Coloured zone boundaries (every boundary of a non-WHITE zone union, clipped to interior_box)
    coloured_boundaries = unary_union([
        extract_boundary(g) for cls, g in class_unions.items() if cls != "WHITE"
    ]).intersection(interior_box)
    all_zone_boundaries = unary_union([
        extract_boundary(wf["geom"]) for wf in win_features
        if wf["pdf_class"] != "WHITE"
    ]).intersection(interior_box)

    # Also isolate direct zone-to-zone boundaries (shared edges between two DIFFERENT coloured classes,
    # excluding road/water boundaries that are widened cartographically on the 1:75k print map)
    coloured_classes = [cls for cls in class_unions if cls != "WHITE"]
    zone_to_zone_parts = []
    for i in range(len(coloured_classes)):
        for j in range(i + 1, len(coloured_classes)):
            shared = class_unions[coloured_classes[i]].boundary.intersection(
                class_unions[coloured_classes[j]].boundary
            )
            if not shared.is_empty:
                zone_to_zone_parts.append(shared)
    zone_to_zone_boundaries = (
        unary_union(zone_to_zone_parts).intersection(interior_box)
        if zone_to_zone_parts else MultiLineString()
    )

    # 3(a) Boundary offset: distance from sampled vector boundaries to nearest PDF colour-class edge
    edge_xy = extract_raster_edge_points(clean_labels, emin, nmax, res_m)
    edge_pts = [Point(float(x), float(y)) for x, y in edge_xy]
    edge_tree = STRtree(edge_pts)
    print(f"Extracted {len(edge_pts)} raster colour-class edge interface points")

    sample_pts_dissolved = sample_lines(coloured_boundaries, step_m=25.0)
    d_dissolved = np.array([
        pt.distance(edge_pts[int(edge_tree.nearest(pt))])
        for pt in sample_pts_dissolved
    ])
    sample_pts_all_zone = sample_lines(all_zone_boundaries, step_m=25.0)
    d_all_zone = np.array([
        pt.distance(edge_pts[int(edge_tree.nearest(pt))])
        for pt in sample_pts_all_zone
    ])
    sample_pts_z2z = sample_lines(zone_to_zone_boundaries, step_m=15.0)
    d_z2z = np.array([
        pt.distance(edge_pts[int(edge_tree.nearest(pt))])
        for pt in sample_pts_z2z
    ]) if sample_pts_z2z else np.array([])

    def dist_summary(arr: np.ndarray) -> dict[str, float]:
        return {
            "n": int(len(arr)),
            "median_m": float(np.median(arr)),
            "mean_m": float(np.mean(arr)),
            "p90_m": float(np.percentile(arr, 90)),
            "p95_m": float(np.percentile(arr, 95)),
            "max_m": float(np.max(arr)),
            "within_10m_pct": float((arr <= 10.0).mean() * 100.0),
            "within_15m_pct": float((arr <= 15.0).mean() * 100.0),
        }

    b_dissolved = dist_summary(d_dissolved)
    b_all_zone = dist_summary(d_all_zone)
    b_z2z = dist_summary(d_z2z) if len(d_z2z) else {}
    print("3(a) Boundary offset (dissolved PDF-colour class boundaries):", b_dissolved)
    print("3(a) Boundary offset (all coloured zone polygon boundaries):", b_all_zone)
    print("3(a) Boundary offset (direct zone-to-zone non-road boundaries):", b_z2z)

    # 3(b) 200 random points in the window: does PDF colour class agree with vector zone code?
    rng = np.random.default_rng(42)
    vec_tree = STRtree([wf["geom"] for wf in win_features])

    # Keep points 15 m inside window edges so boundary effects don't confuse
    rand_e = rng.uniform(emin + 15.0, emax - 15.0, size=200)
    rand_n = rng.uniform(nmin + 15.0, nmax - 15.0, size=200)

    point_records = []
    confusion = collections.Counter()
    mismatch_details = []
    for idx in range(200):
        e, n = float(rand_e[idx]), float(rand_n[idx])
        pt = Point(e, n)
        cands = vec_tree.query(pt, predicate="intersects")
        if len(cands) == 0:
            vec_group = "NONE"
            vec_block = ""
            vec_cls = "WHITE"
        else:
            # Prefer coloured zone if a thin boundary/overlap occurs, else first match
            matched = [win_features[int(i)] for i in cands]
            wf = matched[0]
            vec_group = wf["group"]
            vec_block = wf["block"]
            vec_cls = wf["pdf_class"]

        col = int(np.clip(round((e - emin) / res_m - 0.5), 0, w - 1))
        row = int(np.clip(round((nmax - n) / res_m - 0.5), 0, h - 1))
        pdf_cls_clean = CLASS_NAMES[int(clean_labels[row, col])]
        raw_id = int(raw_labels[row, col])
        pdf_cls_raw = "INK" if raw_id == -1 else CLASS_NAMES[raw_id]
        # 5x5 neighborhood mode around point (handles single-pixel line/road-casing noise)
        patch = clean_labels[max(0, row - 2):min(h, row + 3), max(0, col - 2):min(w, col + 3)]
        vals, cnts = np.unique(patch, return_counts=True)
        pdf_cls_mode = CLASS_NAMES[int(vals[np.argmax(cnts)])]

        agree = (pdf_cls_clean == vec_cls)
        agree_mode = (pdf_cls_mode == vec_cls)
        dist_to_pdf_cls = None
        if not agree and pdf_cls_clean in class_unions:
            dist_to_pdf_cls = round(float(pt.distance(class_unions[pdf_cls_clean])), 1)
        confusion[(vec_cls, pdf_cls_clean)] += 1
        rec = {
            "id": idx + 1,
            "e_m": round(e, 2),
            "n_m": round(n, 2),
            "vec_group": vec_group,
            "vec_block": wf["block"] if len(cands) else "",
            "vec_class": vec_cls,
            "pdf_class_clean": pdf_cls_clean,
            "pdf_class_mode5x5": pdf_cls_mode,
            "pdf_class_raw": pdf_cls_raw,
            "agree": agree,
            "agree_mode5x5": agree_mode,
            "dist_to_pdf_class_m": dist_to_pdf_cls,
        }
        point_records.append(rec)
        if not agree:
            mismatch_details.append(rec)

    n_agree = sum(1 for r in point_records if r["agree"])
    n_agree_mode = sum(1 for r in point_records if r["agree_mode5x5"])
    # Also compute agreement on coloured-zone points vs non-overlay road/water points
    n_zone_pts = sum(1 for r in point_records if r["vec_class"] != "WHITE")
    n_zone_agree = sum(1 for r in point_records if r["vec_class"] != "WHITE" and r["agree"])
    # Exclude overlay dashed/widened road lines (ถนนโครงการ / ถนนเดิมขยาย / ทางรถไฟ) drawn on top of fills
    overlay_symbol_groups = {"ถนนโครงการ", "ถนนเดิมขยาย", "ทางรถไฟ"}
    n_non_sym = sum(1 for r in point_records if r["vec_group"] not in overlay_symbol_groups)
    n_non_sym_agree = sum(
        1 for r in point_records
        if r["vec_group"] not in overlay_symbol_groups and r["agree"]
    )

    print(f"3(b) 200 random points agreement (ink-cleaned pixel): {n_agree}/200 ({n_agree/2:.1f}%)")
    print(f"     200 random points agreement (5x5 mode):          {n_agree_mode}/200 ({n_agree_mode/2:.1f}%)")
    print(f"     Coloured zone points only:                       {n_zone_agree}/{n_zone_pts} ({100*n_zone_agree/max(1,n_zone_pts):.1f}%)")
    print(f"     Excluding dashed/symbol overlays (ถนนเดิมขยาย/โครงการ/รถไฟ): {n_non_sym_agree}/{n_non_sym} ({100*n_non_sym_agree/max(1,n_non_sym):.1f}%)")
    # Secondary diagnostic: agreement on points at least 25 m inside a non-road zone polygon
    interior_zone_pts = [
        r for r, e_m, n_m in zip(point_records, rand_e, rand_n)
        if r["vec_class"] != "WHITE"
        and any(
            wf["geom"].boundary.distance(Point(float(e_m), float(n_m))) >= 25.0
            for wf in win_features
            if wf["pdf_class"] == r["vec_class"] and wf["geom"].contains(Point(float(e_m), float(n_m)))
        )
    ]
    n_int_agree = sum(1 for r in interior_zone_pts if r["agree"])
    print(f"     Interior zone points (>=25m from zone edge):     {n_int_agree}/{len(interior_zone_pts)} ({100*n_int_agree/max(1,len(interior_zone_pts)):.1f}%)")
    print("     Mismatches:", len(mismatch_details))
    for m in mismatch_details:
        print(
            f"       #{m['id']:3d} ({m['e_m']:.0f},{m['n_m']:.0f})"
            f" vec={m['vec_group']}({m['vec_class']}) pdf={m['pdf_class_clean']}"
            f" raw={m['pdf_class_raw']} dist_to_{m['pdf_class_clean']}={m['dist_to_pdf_class_m']}m"
        )

    # 4. Save clean overlay PNG for the report: vector zone outlines on georeferenced PDF
    #    Draw zone boundaries in crisp bright cyan (#00FFFF) and road/water/other in thinner teal,
    #    plus plot the 200 random sample points (green circles = agree, yellow/magenta diamonds = disagree)
    ov = Image.fromarray(rgb.copy())
    draw = ImageDraw.Draw(ov)

    def en2px(x: float, y: float) -> tuple[float, float]:
        return ((x - emin) / res_m - 0.5, (nmax - y) / res_m - 0.5)

    for wf in win_features:
        g = wf["geom"]
        is_zone = wf["pdf_class"] in OVERLAY_OUTLINE_CLASSES
        color = (0, 255, 255) if is_zone else (0, 180, 180)
        width = 2 if is_zone else 1
        polys = [g] if isinstance(g, Polygon) else [p for p in getattr(g, "geoms", []) if isinstance(p, Polygon)]
        for poly in polys:
            pts = [en2px(x, y) for x, y in poly.exterior.coords]
            if len(pts) >= 2:
                draw.line(pts, fill=color, width=width)
            for ring in poly.interiors:
                pts_i = [en2px(x, y) for x, y in ring.coords]
                if len(pts_i) >= 2:
                    draw.line(pts_i, fill=color, width=width)

    overlay_path = ROOT / "overlay.png"
    ov.save(overlay_path)
    print(f"Saved report overlay PNG: {overlay_path}")

    # Also save a diagnostic image showing the 200 sample points & mismatches
    pts_im = ov.copy()
    pdraw = ImageDraw.Draw(pts_im)
    for r in point_records:
        px, py = en2px(r["e_m"], r["n_m"])
        rad = 4
        col_pt = (0, 230, 0) if r["agree"] else (255, 255, 0)
        outline_pt = (0, 0, 0)
        pdraw.ellipse([px - rad, py - rad, px + rad, py + rad], fill=col_pt, outline=outline_pt, width=1)
    pts_im.save(DATA_DIR / "inspect" / "overlay_with_200pts.png")

    metrics = {
        "window_utm": [emin, nmin, emax, nmax],
        "resolution_m_per_px": res_m,
        "ink_pixel_fraction_pct": round(ink_frac * 100.0, 2),
        "vector_features_in_window": len(win_features),
        "invalid_geometries_citywide": invalid_count,
        "boundary_offset_dissolved_colour": b_dissolved,
        "boundary_offset_all_zone_polygons": b_all_zone,
        "boundary_offset_zone_to_zone": b_z2z,
        "random_points": {
            "total": 200,
            "agree_count": n_agree,
            "agree_pct": round(n_agree / 2.0, 2),
            "agree_mode5x5_count": n_agree_mode,
            "agree_mode5x5_pct": round(n_agree_mode / 2.0, 2),
            "coloured_zone_total": n_zone_pts,
            "coloured_zone_agree": n_zone_agree,
            "coloured_zone_agree_pct": round(100.0 * n_zone_agree / max(1, n_zone_pts), 2),
            "excl_overlay_symbols_total": n_non_sym,
            "excl_overlay_symbols_agree": n_non_sym_agree,
            "excl_overlay_symbols_agree_pct": round(100.0 * n_non_sym_agree / max(1, n_non_sym), 2),
            "interior_25m_total": len(interior_zone_pts),
            "interior_25m_agree": n_int_agree,
            "interior_25m_agree_pct": round(100.0 * n_int_agree / max(1, len(interior_zone_pts)), 2),
            "confusion_matrix": {f"{k[0]}->{k[1]}": v for k, v in sorted(confusion.items())},
            "mismatches": mismatch_details,
        },
    }
    (DATA_DIR / "crosscheck_metrics.json").write_text(
        json.dumps(metrics, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    print(f"Saved metrics: {DATA_DIR / 'crosscheck_metrics.json'}")


if __name__ == "__main__":
    main()
