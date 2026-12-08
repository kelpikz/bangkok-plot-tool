"""Run the 40-segment BMA ROAD_WIDTH vs BMA_Property2566/7 public-way polygon comparison.

Run: E:/Projects/generalistMachines/pocs/building-heights/.venv/Scripts/python.exe -I run_40_comparison.py
"""
from __future__ import annotations

import json
import pathlib
import sys

import numpy as np
import pyproj
import shapely
from shapely.geometry import LineString, shape
from shapely.ops import unary_union
from shapely.strtree import STRtree

sys.stdout.reconfigure(encoding="utf-8")

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
to_utm_tr = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:32647", always_xy=True)


def to_utm(geom):
    return shapely.transform(
        geom, lambda xy: np.column_stack(to_utm_tr.transform(xy[:, 0], xy[:, 1])), interleaved=True
    )


def load(name: str) -> list[dict]:
    return json.loads((DATA_DIR / name).read_text(encoding="utf-8"))["features"]


THRESHOLDS = [6.0, 10.0, 12.0, 16.0, 20.0, 30.0]


def rule_class_ge(w: float | None) -> str:
    """Half-open rule classes [0,6), [6,10), [10,12), [12,16), [16,20), [20,30), [30,inf)."""
    if w is None or w <= 0 or w > 120:
        return "invalid"
    if w < 6:
        return "<6"
    if w < 10:
        return "6-10"
    if w < 12:
        return "10-12"
    if w < 16:
        return "12-16"
    if w < 20:
        return "16-20"
    if w < 30:
        return "20-30"
    return ">=30"


def rule_class_mr55(w: float | None) -> str:
    """Variant where 20 m threshold is strict >20 (MR 55 cl. 41: 10-20 inclusive vs >20)."""
    if w is None or w <= 0 or w > 120:
        return "invalid"
    if w < 6:
        return "<6"
    if w < 10:
        return "6-10"
    if w < 12:
        return "10-12"
    if w < 16:
        return "12-16"
    if w <= 20:
        return "16-20"
    if w < 30:
        return "20-30"
    return ">=30"


# 40 stratified road segments: (layer_id, OBJECTID, area_group, English label)
SAMPLE_40 = [
    # --- Central Bangkok (21 segments) ---
    (0, 359, "central", "Silom Rd (Bang Rak)"),
    (0, 353, "central", "Sathorn North Rd (Bang Rak)"),
    (0, 348, "central", "Sathorn / St Louis 3 (Sathon)"),
    (0, 309, "central", "Rama IV Rd (Pathum Wan)"),
    (0, 595, "central", "Rama IV Rd (Khlong Toei)"),
    (1, 7259, "central", "Sukhumvit Soi 11 (Watthana)"),
    (1, 5599, "central", "Sukhumvit Soi 24 (Khlong Toei)"),
    (0, 335, "central", "Ratchadaphisek Rd (Din Daeng)"),
    (0, 488, "central", "Ratchadaphisek Rd (Thonburi)"),
    (0, 753, "central", "Ratchadaphisek Rd (Chatuchak)"),
    (1, 8, "central", "Soi Samran Rat (Phra Nakhon)"),
    (1, 23, "central", "Trok Mahannop (Phra Nakhon)"),
    (1, 350, "central", "Soi Silom 3 / Piphat (Bang Rak)"),
    (1, 409, "central", "Soi Sathorn 8 (Bang Rak)"),
    (0, 298, "central", "Pramuan Rd (Bang Rak)"),
    (0, 333, "central", "Rong Mueang Rd (Pathum Wan)"),
    (0, 163, "central", "Song Sawat Rd (Samphanthawong)"),
    (0, 264, "central", "Convent Rd (Bang Rak)"),
    (0, 639, "central", "Asok Montri / Sukhumvit 21 (Watthana)"),
    (0, 644, "central", "Ekkamai / Sukhumvit 63 (Watthana)"),
    (0, 643, "central", "Thonglor / Sukhumvit 55 (Watthana)"),
    # --- Outer Bangkok (19 segments) ---
    (1, 9777, "outer", "Bang Na-Trat Rd (Bang Na)"),
    (1, 9681, "outer", "Soi Bang Na-Trat 13 (Bang Na)"),
    (0, 634, "outer", "Udom Suk / Sukhumvit 103 (Bang Na)"),
    (1, 1681, "outer", "Suwinthawong Soi 30 (Min Buri)"),
    (1, 1706, "outer", "Suwinthawong Soi 22 (Min Buri)"),
    (1, 1711, "outer", "Hathai Rat Soi 19 (Min Buri)"),
    (1, 1715, "outer", "Ramkhamhaeng Soi 192 (Min Buri)"),
    (1, 1682, "outer", "Ramkhamhaeng Soi 182 (Min Buri)"),
    (1, 7297, "outer", "Phetkasem 69 Yaek 5-1 (Bang Khae)"),
    (1, 7294, "outer", "Phetkasem 69 Yaek 7-1 (Bang Khae)"),
    (0, 134, "outer", "Soi Inthapat 13 (Bang Khae)"),
    (0, 141, "outer", "Khlong Nong Yai Rd (Bang Khae)"),
    (0, 135, "outer", "Soi Phetkasem 63 (Bang Khae)"),
    (0, 4, "outer", "Khlong 10-14 Rd (Nong Chok)"),
    (0, 14, "outer", "Chatu Chot Rd (Sai Mai)"),
    (0, 152, "outer", "Chimphli Rd (Taling Chan)"),
    (0, 202, "outer", "Ma Charoen / Phetkasem 81 (Nong Khaem)"),
    (0, 69, "outer", "Watcharaphon Rd (Sai Mai)"),
    (0, 8, "outer", "Khum Klao Rd (Min Buri)"),
]


def measure_segment(ls4326: LineString, ls_utm: LineString, tree_t1: STRtree, pw_t1: list, max_half=150.0):
    hit = [pw_t1[i] for i in tree_t1.query(ls_utm.buffer(130.0), predicate="intersects")]
    u = unary_union(hit) if hit else None

    transects = []
    single_vals = []
    span_vals = []
    mid4326 = ls4326.interpolate(0.5 * ls4326.length)

    for frac in (0.25, 0.50, 0.75):
        d = frac * ls_utm.length
        pt = ls_utm.interpolate(d)
        pt4 = ls4326.interpolate(frac * ls4326.length)
        pa = ls_utm.interpolate(max(0.0, d - 2.0))
        pb = ls_utm.interpolate(min(ls_utm.length, d + 2.0))
        dx, dy = pb.x - pa.x, pb.y - pa.y
        norm = (dx * dx + dy * dy) ** 0.5
        if norm == 0 or u is None:
            transects.append({"frac": frac, "lat": pt4.y, "lon": pt4.x, "single_m": None, "span_m": None})
            continue
        nx, ny = -dy / norm, dx / norm
        line = LineString([(pt.x - max_half * nx, pt.y - max_half * ny),
                           (pt.x + max_half * nx, pt.y + max_half * ny)])
        inter = line.intersection(u)
        ivs = []
        for g in getattr(inter, "geoms", [inter]):
            if g.geom_type == "LineString" and not g.is_empty and len(g.coords) >= 2:
                c = list(g.coords)
                s0 = (c[0][0] - pt.x) * nx + (c[0][1] - pt.y) * ny
                s1 = (c[-1][0] - pt.x) * nx + (c[-1][1] - pt.y) * ny
                ivs.append((min(s0, s1), max(s0, s1), abs(s1 - s0)))
        ivs.sort()

        # Primary polygon crossing within 6m of road centerline
        near = [iv for iv in ivs if iv[0] <= 6.0 and iv[1] >= -6.0]
        if not near:
            transects.append({"frac": frac, "lat": pt4.y, "lon": pt4.x, "single_m": None, "span_m": None})
            continue

        primary = min(near, key=lambda iv: 0.0 if iv[0] <= 0 <= iv[1] else min(abs(iv[0]), abs(iv[1])))
        w_single = primary[2]

        # Span across median cutouts <= 8.5m within the same corridor
        idx0 = ivs.index(primary)
        lo_s, hi_s = primary[0], primary[1]
        j = idx0 - 1
        while j >= 0 and (lo_s - ivs[j][1]) <= 8.5:
            lo_s = ivs[j][0]
            j -= 1
        j = idx0 + 1
        while j < len(ivs) and (ivs[j][0] - hi_s) <= 8.5:
            hi_s = ivs[j][1]
            j += 1
        w_span = hi_s - lo_s

        single_vals.append(w_single)
        span_vals.append(w_span)
        transects.append({
            "frac": frac,
            "lat": round(pt4.y, 6),
            "lon": round(pt4.x, 6),
            "single_m": round(w_single, 2),
            "span_m": round(w_span, 2),
            "intervals": [(round(a, 2), round(b, 2)) for a, b, _ in ivs[:6]],
        })

    med_single = round(float(np.median(single_vals)), 2) if single_vals else None
    med_span = round(float(np.median(span_vals)), 2) if span_vals else None
    return {
        "mid_lat": round(mid4326.y, 6),
        "mid_lon": round(mid4326.x, 6),
        "transects": transects,
        "median_single_m": med_single,
        "median_span_m": med_span,
    }


def main() -> None:
    assert len(SAMPLE_40) == 40
    r0 = {f["properties"]["OBJECTID"]: f for f in load("road_bma_0.geojson")}
    r1 = {f["properties"]["OBJECTID"]: f for f in load("road_bma_1.geojson")}
    pw = load("bma_public_way_layer7.geojson")
    pw_t1 = [to_utm(shape(f["geometry"]).buffer(0)) for f in pw if str(f["properties"].get("PBW_TYPE")) == "1"]
    tree_t1 = STRtree(pw_t1)

    rows = []
    for lid, oid, area_grp, label in SAMPLE_40:
        f = (r0 if lid == 0 else r1)[oid]
        p = f["properties"]
        g4 = shape(f["geometry"])
        ls4 = max(g4.geoms, key=lambda x: x.length) if g4.geom_type == "MultiLineString" else g4
        ls_utm = to_utm(ls4)
        m = measure_segment(ls4, ls_utm, tree_t1, pw_t1)
        rw = round(float(p["ROAD_WIDTH"]), 2)
        pw_w = m["median_span_m"]
        pw_single = m["median_single_m"]
        abs_diff = round(abs(pw_w - rw), 2) if pw_w is not None else None
        cls_rw = rule_class_ge(rw)
        cls_pw = rule_class_ge(pw_w)
        cls_rw_mr55 = rule_class_mr55(rw)
        cls_pw_mr55 = rule_class_mr55(pw_w)
        row = {
            "layer": lid,
            "objectid": oid,
            "area": area_grp,
            "label": label,
            "road_name_th": p.get("ROAD_NAME"),
            "district_th": p.get("DISTRICT_NAME"),
            "road_width": rw,
            "surface_width": p.get("SURFACE_WIDTH"),
            "road_lane": p.get("ROAD_LANE"),
            "seg_len_m": round(ls_utm.length, 1),
            "mid_lat": m["mid_lat"],
            "mid_lon": m["mid_lon"],
            "pbw_width_m": pw_w,
            "pbw_single_m": pw_single,
            "diff_m": round(pw_w - rw, 2),
            "abs_diff_m": abs_diff,
            "within_2m": abs_diff <= 2.0,
            "class_rw": cls_rw,
            "class_pbw": cls_pw,
            "class_changed_ge": cls_rw != cls_pw,
            "class_changed_mr55": cls_rw_mr55 != cls_pw_mr55,
            "transects": m["transects"],
        }
        rows.append(row)

    abs_diffs = [r["abs_diff_m"] for r in rows]
    within_2m_n = sum(1 for r in rows if r["within_2m"])
    cls_chg_ge = sum(1 for r in rows if r["class_changed_ge"])
    cls_chg_mr55 = sum(1 for r in rows if r["class_changed_mr55"])
    abs_diffs_single = [round(abs(r["pbw_single_m"] - r["road_width"]), 2) for r in rows]

    summary = {
        "n_segments": len(rows),
        "n_central": sum(1 for r in rows if r["area"] == "central"),
        "n_outer": sum(1 for r in rows if r["area"] == "outer"),
        "n_layer0": sum(1 for r in rows if r["layer"] == 0),
        "n_layer1": sum(1 for r in rows if r["layer"] == 1),
        "median_abs_diff_m": round(float(np.median(abs_diffs)), 2),
        "mean_abs_diff_m": round(float(np.mean(abs_diffs)), 2),
        "p90_abs_diff_m": round(float(np.percentile(abs_diffs, 90)), 2),
        "max_abs_diff_m": round(float(np.max(abs_diffs)), 2),
        "within_2m_count": within_2m_n,
        "within_2m_pct": round(100.0 * within_2m_n / len(rows), 1),
        "class_changed_ge_count": cls_chg_ge,
        "class_changed_ge_pct": round(100.0 * cls_chg_ge / len(rows), 1),
        "class_changed_mr55_count": cls_chg_mr55,
        "class_changed_mr55_pct": round(100.0 * cls_chg_mr55 / len(rows), 1),
        "single_interval_median_abs_diff_m": round(float(np.median(abs_diffs_single)), 2),
    }

    out = {"summary": summary, "segments": rows}
    (DATA_DIR / "road_40_benchmark.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("SUMMARY:", json.dumps(summary, indent=2))
    print("\n--- Per-Segment Table ---")
    for i, r in enumerate(rows, 1):
        print(
            f"{i:2d}. {r['label']:40s} | rw={r['road_width']:5.1f} | pbw={r['pbw_width_m']:6.2f} "
            f"| diff={r['diff_m']:+6.2f} | <=2m:{str(r['within_2m']):5s} | {r['class_rw']}->{r['class_pbw']} (chg={r['class_changed_ge']})"
        )


if __name__ == "__main__":
    main()
