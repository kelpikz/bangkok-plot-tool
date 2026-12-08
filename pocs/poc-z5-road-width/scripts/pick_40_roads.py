"""Inspect 40-road candidate selection across Bangkok districts and rule-width classes.

Run: E:/Projects/generalistMachines/pocs/building-heights/.venv/Scripts/python.exe -I pick_40_roads.py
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


def rule_class(w: float | None) -> str:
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


def measure_3_transects(ls: LineString, tree_t1: STRtree, pw_t1: list, max_half=150.0):
    hit = [pw_t1[i] for i in tree_t1.query(ls.buffer(120.0), predicate="intersects")]
    if not hit:
        return None, [], [], []
    u = unary_union(hit)
    single_ws = []
    span_ws = []
    details = []
    for frac in (0.25, 0.50, 0.75):
        d = frac * ls.length
        pt = ls.interpolate(d)
        pa = ls.interpolate(max(0.0, d - 2.0))
        pb = ls.interpolate(min(ls.length, d + 2.0))
        dx, dy = pb.x - pa.x, pb.y - pa.y
        norm = (dx * dx + dy * dy) ** 0.5
        if norm == 0:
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
        # Interval containing s=0 (tolerance 3m if centerline slightly offset)
        near = [iv for iv in ivs if iv[0] <= 3.0 and iv[1] >= -3.0]
        if not near:
            details.append((frac, None, None, [(round(a, 1), round(b, 1)) for a, b, _ in ivs[:4]]))
            continue
        # Primary interval containing or closest to 0
        primary = min(near, key=lambda iv: 0.0 if iv[0] <= 0 <= iv[1] else min(abs(iv[0]), abs(iv[1])))
        w_single = primary[2]

        # Also check median-gap merging: merge contiguous intervals separated by gap <= 8.0m from primary
        idx0 = ivs.index(primary)
        lo_s, hi_s = primary[0], primary[1]
        j = idx0 - 1
        while j >= 0 and (lo_s - ivs[j][1]) <= 8.0:
            lo_s = ivs[j][0]
            j -= 1
        j = idx0 + 1
        while j < len(ivs) and (ivs[j][0] - hi_s) <= 8.0:
            hi_s = ivs[j][1]
            j += 1
        w_span = hi_s - lo_s
        single_ws.append(w_single)
        span_ws.append(w_span)
        details.append((frac, round(w_single, 2), round(w_span, 2), [(round(a, 1), round(b, 1)) for a, b, _ in ivs[:4]]))
    return (
        float(np.median(single_ws)) if single_ws else None,
        single_ws,
        span_ws,
        details,
    )


def main() -> None:
    r0 = load("road_bma_0.geojson")
    r1 = load("road_bma_1.geojson")
    pw = load("bma_public_way_layer7.geojson")
    pw_t1 = [to_utm(shape(f["geometry"]).buffer(0)) for f in pw if str(f["properties"].get("PBW_TYPE")) == "1"]
    tree_t1 = STRtree(pw_t1)

    r0_oid = {f["properties"]["OBJECTID"]: f for f in r0}
    r1_oid = {f["properties"]["OBJECTID"]: f for f in r1}

    # Additional diverse candidates to inspect across districts and classes
    extra_specs = [
        # Central (<6, 6-10, 10-12, 12-16, 16-20, 20-30, 30+)
        (1, 8, "Phra Nakhon: Soi Samran Rat (<6)"),
        (1, 23, "Phra Nakhon: Trok Mahannop (<6)"),
        (1, 350, "Bang Rak: Soi Silom 3 (6-10)"),
        (1, 409, "Bang Rak: Soi Sathorn 8 (6-10)"),
        (0, 298, "Bang Rak: Thanon Pramuan (6-10)"),
        (0, 394, "Yan Nawa: Thanon Yen Akat (6-10)"),
        (0, 333, "Pathum Wan: Thanon Rong Mueang (10-12)"),
        (0, 163, "Samphanthawong: Thanon Song Sawat (10-12)"),
        (0, 264, "Bang Rak: Thanon Convent (12-16)"),
        (0, 299, "Bang Rak: Thanon Pan (12-16)"),
        (0, 639, "Watthana: Asok Montri / Sukhumvit 21 (12-16)"),
        (0, 641, "Khlong Toei: Sukhumvit 40 (12-16)"),
        (0, 269, "Sathon: Thanon Chan (16-20)"),
        (0, 644, "Watthana: Ekkamai / Sukhumvit 63 (16-20)"),
        (0, 365, "Huai Khwang: Phrom Phong / Sukhumvit 39 (16-20)"),
        (0, 256, "Samphanthawong: Yaowarat (20-30)"),
        (0, 643, "Watthana: Thonglor / Sukhumvit 55 (20-30)"),
        (0, 591, "Watthana: Pridi Banomyong / Sukhumvit 71 (20-30)"),
        (0, 300, "Pathum Wan: Phaya Thai (30+)"),
        (0, 626, "Khlong Toei: Sukhumvit (30+)"),
        # Outer: Min Buri, Bang Khae, Bang Na, Nong Chok, Sai Mai, Taling Chan, Lat Krabang, Prawet
        (1, 1681, "Min Buri: Suwinthawong 30 (<6)"),
        (1, 1706, "Min Buri: Suwinthawong 22 (<6)"),
        (1, 1738, "Min Buri: Rat Uthit 5 (<6)"),
        (1, 1711, "Min Buri: Hathai Rat 19 (6-10)"),
        (1, 1715, "Min Buri: Ramkhamhaeng 192 (6-10)"),
        (1, 1682, "Min Buri: Ramkhamhaeng 182 (10-12)"),
        (1, 7297, "Bang Khae: Phetkasem 69 Yaek 5-1 (6-10)"),
        (1, 7294, "Bang Khae: Phetkasem 69 Yaek 7-1 (6-10)"),
        (0, 134, "Bang Khae: Soi Inthapat 13 (6-10)"),
        (0, 141, "Bang Khae: Khlong Nong Yai (6-10)"),
        (0, 135, "Bang Khae: Soi Phetkasem 63 (10-12)"),
        (1, 9681, "Bang Na: Soi Bang Na-Trat 13 (<6)"),
        (1, 9696, "Bang Na: Soi Bang Na-Trat 24 (6-10)"),
        (0, 634, "Bang Na: Udom Suk / Sukhumvit 103 (20-30)"),
        (0, 4, "Nong Chok: Khlong 10-14 (12-16)"),
        (0, 14, "Sai Mai: Chatu Chot (12-16)"),
        (0, 152, "Taling Chan: Chimphli (12-16)"),
        (0, 202, "Nong Khaem: Ma Charoen / Phetkasem 81 (16-20)"),
        (0, 69, "Sai Mai: Watcharaphon (20-30)"),
        (0, 614, "Prawet: Srinakarin (30+)"),
        (0, 8, "Min Buri: Khum Klao (30+)"),
    ]
    # Combine with key required roads
    required = [
        (0, 359, "REQ Silom"),
        (0, 353, "REQ Sathorn North"),
        (0, 355, "REQ Sathorn South"),
        (0, 309, "REQ Rama IV Pathumwan"),
        (0, 595, "REQ Rama IV Khlong Toei"),
        (1, 7259, "REQ Sukhumvit 11"),
        (1, 5599, "REQ Sukhumvit 24"),
        (0, 335, "REQ Ratchadaphisek Din Daeng"),
        (0, 488, "REQ Ratchadaphisek Thonburi"),
        (0, 753, "REQ Ratchadaphisek Chatuchak"),
        (1, 9777, "REQ Bang Na-Trat"),
    ]

    for lid, oid, label in required + extra_specs:
        f = (r0_oid if lid == 0 else r1_oid)[oid]
        p = f["properties"]
        gu = to_utm(shape(f["geometry"]))
        ls = max(gu.geoms, key=lambda x: x.length) if gu.geom_type == "MultiLineString" else gu
        res = measure_3_transects(ls, tree_t1, pw_t1)
        if res[0] is None:
            print(f"MISS {label} L{lid} {oid} {p['ROAD_NAME']}")
            continue
        med_single, single_ws, span_ws, details = res
        med_span = float(np.median(span_ws))
        rw = p.get("ROAD_WIDTH")
        print(
            f"{label:42s} | L{lid} {oid:5d} | {p['DISTRICT_NAME']:14s} | rw={rw:5.1f} "
            f"| single={med_single:6.2f} (span={med_span:6.2f}) | diff={med_single-rw:+6.2f} | cls={rule_class(rw)}->{rule_class(med_single)}"
        )


if __name__ == "__main__":
    main()
