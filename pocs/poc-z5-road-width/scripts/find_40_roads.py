"""Inspect detailed transect profiles and build a clean stratified 40-segment sample across Bangkok.

Run: E:/Projects/generalistMachines/pocs/building-heights/.venv/Scripts/python.exe -I find_40_roads.py
"""
from __future__ import annotations

import json
import pathlib
import sys
from collections import defaultdict

import numpy as np
import pyproj
import shapely
from shapely.geometry import LineString, Point, shape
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


def transect_measure(pt: Point, tx: float, ty: float, union_poly, max_half=150.0, center_tol=18.0):
    """Cast perpendicular transect at pt along normal (-ty, tx).
    Return all intervals (lo, hi, length) and the selected road-crossings interval(s).
    """
    nx, ny = -ty, tx
    line = LineString([(pt.x - max_half * nx, pt.y - max_half * ny),
                       (pt.x + max_half * nx, pt.y + max_half * ny)])
    inter = line.intersection(union_poly)
    if inter.is_empty:
        return [], None
    ivs = []
    for g in getattr(inter, "geoms", [inter]):
        if g.geom_type == "LineString":
            coords = list(g.coords)
            s0 = (coords[0][0] - pt.x) * nx + (coords[0][1] - pt.y) * ny
            s1 = (coords[-1][0] - pt.x) * nx + (coords[-1][1] - pt.y) * ny
            lo, hi = min(s0, s1), max(s0, s1)
            ivs.append((lo, hi, hi - lo))
    ivs.sort()
    # Select interval containing s=0 (or closest to s=0 within center_tol)
    containing = [iv for iv in ivs if iv[0] <= 0.5 and iv[1] >= -0.5]
    if containing:
        best = max(containing, key=lambda x: x[2])
        return ivs, best[2]
    # Check if s=0 sits inside a small gap (e.g. median) between two strips within 15m of 0
    near = [iv for iv in ivs if abs(0.5 * (iv[0] + iv[1])) <= center_tol or (iv[0] <= center_tol and iv[1] >= -center_tol)]
    if not near:
        return ivs, None
    # Closest single interval
    best = min(near, key=lambda iv: 0.0 if iv[0] <= 0 <= iv[1] else min(abs(iv[0]), abs(iv[1])))
    return ivs, best[2]


def inspect_feature(lid, f, tree_t1, pw_t1):
    p = f["properties"]
    gu = to_utm(shape(f["geometry"]))
    ls = max(gu.geoms, key=lambda x: x.length) if gu.geom_type == "MultiLineString" else gu
    hit = [pw_t1[i] for i in tree_t1.query(ls.buffer(120.0), predicate="intersects")]
    if not hit:
        return None
    u = unary_union(hit)
    res = []
    for frac in (0.25, 0.50, 0.75):
        d = frac * ls.length
        pt = ls.interpolate(d)
        pa = ls.interpolate(max(0.0, d - 2.0))
        pb = ls.interpolate(min(ls.length, d + 2.0))
        dx, dy = pb.x - pa.x, pb.y - pa.y
        norm = (dx * dx + dy * dy) ** 0.5
        if norm == 0:
            continue
        ivs, w = transect_measure(pt, dx / norm, dy / norm, u)
        res.append((frac, w, [(round(a, 1), round(b, 1), round(c, 1)) for a, b, c in ivs[:5]]))
    return ls.length, res


def main() -> None:
    r0 = load("road_bma_0.geojson")
    r1 = load("road_bma_1.geojson")
    pw = load("bma_public_way_layer7.geojson")

    pw_t1 = []
    for f in pw:
        if str(f["properties"].get("PBW_TYPE")) == "1":
            g = shape(f["geometry"])
            if not g.is_valid:
                g = g.buffer(0)
            pw_t1.append(to_utm(g))
    tree_t1 = STRtree(pw_t1)

    r0_oid = {f["properties"]["OBJECTID"]: f for f in r0}
    r1_oid = {f["properties"]["OBJECTID"]: f for f in r1}

    # Check key named roads first
    key_list = [
        (0, 359, "Silom"),
        (0, 353, "Sathorn North"),
        (0, 355, "Sathorn South"),
        (0, 348, "Sathorn (St Louis 3)"),
        (0, 309, "Rama IV Pathumwan 1"),
        (0, 319, "Rama IV Pathumwan 2"),
        (0, 595, "Rama IV Khlong Toei"),
        (1, 7259, "Sukhumvit 11"),
        (1, 5599, "Sukhumvit 24"),
        (0, 335, "Ratchadaphisek Din Daeng"),
        (0, 488, "Ratchadaphisek Thonburi"),
        (0, 753, "Ratchadaphisek Chatuchak"),
        (1, 9777, "Bang Na-Trat"),
    ]
    print("=== Key named roads ===")
    for lid, oid, label in key_list:
        f = (r0_oid if lid == 0 else r1_oid)[oid]
        p = f["properties"]
        length, res = inspect_feature(lid, f, tree_t1, pw_t1)
        ws = [x[1] for x in res if x[1] is not None]
        med = float(np.median(ws)) if ws else None
        print(f"[{label}] L{lid} OID={oid} {p['ROAD_NAME']} ({p['DISTRICT_NAME']}) w={p['ROAD_WIDTH']} med={med} len={length:.0f}m")
        for frac, w, ivs in res:
            print(f"   @{frac:.2f}: w={w} | ivs={ivs}")

    # Now scan candidate segments across width classes and central/outer districts
    central_dists = {
        "พระนคร", "ป้อมปราบศัตรูพ่าย", "สัมพันธวงศ์", "ปทุมวัน", "บางรัก", "สาทร",
        "ราชเทวี", "พญาไท", "ดุสิต", "ดินแดง", "ห้วยขวาง", "วัฒนา", "คลองเตย", "ยานนาวา",
    }
    outer_dists = {
        "มีนบุรี", "หนองจอก", "ลาดกระบัง", "คลองสามวา", "สายไหม", "ดอนเมือง",
        "บางนา", "ประเวศ", "สวนหลวง", "บางแค", "หนองแขม", "ทวีวัฒนา", "บางขุนเทียน", "ตลิ่งชัน",
    }

    def bucket(w):
        if w < 6: return "<6"
        if w < 10: return "6-10"
        if w < 12: return "10-12"
        if w < 16: return "12-16"
        if w < 20: return "16-20"
        if w < 30: return "20-30"
        return "30+"

    print("\n=== Scanning clean candidates by district group and width bucket ===")
    pool = defaultdict(list)
    for lid, feats in [(0, r0), (1, r1)]:
        for f in feats:
            p = f["properties"]
            w = p.get("ROAD_WIDTH")
            dn = p.get("DISTRICT_NAME") or ""
            if w is None or w <= 0 or w > 100:
                continue
            zone_grp = "central" if dn in central_dists else ("outer" if dn in outer_dists else None)
            if not zone_grp:
                continue
            gu = to_utm(shape(f["geometry"]))
            ls = max(gu.geoms, key=lambda x: x.length) if gu.geom_type == "MultiLineString" else gu
            if ls.length < 150:
                continue
            # Quick 3-point check
            pts = [ls.interpolate(frac * ls.length) for frac in (0.25, 0.50, 0.75)]
            in_cnt = sum(1 for pt in pts if len(tree_t1.query(pt.buffer(1.0), predicate="intersects")) > 0)
            if in_cnt == 3:
                pool[(zone_grp, bucket(w))].append((lid, p["OBJECTID"], p["ROAD_NAME"], dn, w, p.get("SURFACE_WIDTH"), p.get("ROAD_LANE"), round(ls.length, 0)))

    for k in sorted(pool):
        items = pool[k]
        print(f"  {k}: {len(items)} segments | examples: {items[:4]}")


if __name__ == "__main__":
    main()
