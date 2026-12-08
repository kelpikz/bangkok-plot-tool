"""Inspect geometry of ROAD_BMA polylines and BMA_Property2566/7 polygons on key Bangkok roads.

Run: E:/Projects/generalistMachines/pocs/building-heights/.venv/Scripts/python.exe -I inspect_road_pbw_geometry.py
"""
from __future__ import annotations

import json
import pathlib
import sys

import pyproj
from shapely.geometry import LineString, shape
from shapely.ops import transform, unary_union
from shapely.strtree import STRtree

sys.stdout.reconfigure(encoding="utf-8")

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
to_utm = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:32647", always_xy=True).transform


def load(name: str) -> list[dict]:
    return json.loads((DATA_DIR / name).read_text(encoding="utf-8"))["features"]


def transect_intervals(center_pt, tangent_dx, tangent_dy, poly, half_len=80.0):
    nx, ny = -tangent_dy, tangent_dx
    p1 = (center_pt.x - half_len * nx, center_pt.y - half_len * ny)
    p2 = (center_pt.x + half_len * nx, center_pt.y + half_len * ny)
    line = LineString([p1, p2])
    inter = line.intersection(poly)
    if inter.is_empty:
        return []
    parts = []
    geoms = getattr(inter, "geoms", [inter])
    for g in geoms:
        if g.geom_type == "LineString":
            # signed distance along normal from center_pt
            coords = list(g.coords)
            s0 = (coords[0][0] - center_pt.x) * nx + (coords[0][1] - center_pt.y) * ny
            s1 = (coords[-1][0] - center_pt.x) * nx + (coords[-1][1] - center_pt.y) * ny
            lo, hi = min(s0, s1), max(s0, s1)
            parts.append((round(lo, 2), round(hi, 2), round(hi - lo, 2)))
    parts.sort()
    return parts


def main() -> None:
    r0 = load("road_bma_0.geojson")
    r1 = load("road_bma_1.geojson")
    pw = load("bma_public_way_layer7.geojson")

    pw_t1 = []
    pw_all = []
    pw_all_meta = []
    for f in pw:
        g = shape(f["geometry"])
        if not g.is_valid:
            g = g.buffer(0)
        gu = transform(to_utm, g)
        pw_all.append(gu)
        pw_all_meta.append(f["properties"])
        if str(f["properties"].get("PBW_TYPE")) == "1":
            pw_t1.append(gu)

    tree_t1 = STRtree(pw_t1)
    tree_all = STRtree(pw_all)

    # Check specific OIDs from earlier explore_layers output
    targets = [
        (0, 359, "Silom"),
        (0, 353, "Sathorn North"),
        (0, 355, "Sathorn South"),
        (0, 309, "Rama IV Pathumwan"),
        (0, 595, "Rama IV Khlong Toei"),
        (1, 7259, "Sukhumvit 11"),
        (1, 5599, "Sukhumvit 24"),
        (0, 335, "Ratchadaphisek Din Daeng"),
        (0, 602, "Ratchadaphisek Khlong Toei"),
        (1, 9777, "Bang Na-Trat"),
        (1, 1701, "Min Buri soi (Charoen Phatthana 7)"),
        (1, 1779, "Min Buri soi (Tan Diao)"),
        (1, 7312, "Bang Khae soi (Phutthamonthon Sai 3 Soi 13)"),
        (0, 134, "Bang Khae soi (Inthapat 13)"),
    ]

    r0_by_oid = {f["properties"]["OBJECTID"]: f for f in r0}
    r1_by_oid = {f["properties"]["OBJECTID"]: f for f in r1}

    for lid, oid, label in targets:
        f = (r0_by_oid if lid == 0 else r1_by_oid)[oid]
        p = f["properties"]
        gu = transform(to_utm, shape(f["geometry"]))
        # pick longest LineString if MultiLineString
        if gu.geom_type == "MultiLineString":
            ls = max(gu.geoms, key=lambda x: x.length)
        else:
            ls = gu

        hit_t1 = [pw_t1[i] for i in tree_t1.query(ls.buffer(60.0), predicate="intersects")]
        union_t1 = unary_union(hit_t1) if hit_t1 else None

        hit_all_idx = tree_all.query(ls.buffer(60.0), predicate="intersects")
        types_near = set(
            (str(pw_all_meta[i].get("PBW_TYPE")), pw_all_meta[i].get("PBW_NAME"))
            for i in hit_all_idx
        )

        print(f"\n=== [{label}] L{lid} OID={oid} {p.get('ROAD_NAME')} ({p.get('DISTRICT_NAME')}) ===")
        print(
            f"  ROAD_WIDTH={p.get('ROAD_WIDTH')}, SURFACE={p.get('SURFACE_WIDTH')}, "
            f"LANE={p.get('ROAD_LANE')}, geom={gu.geom_type} (parts={len(gu.geoms) if hasattr(gu,'geoms') else 1}), "
            f"longest_len={ls.length:.1f}m, hit_t1={len(hit_t1)}"
        )
        if not hit_t1:
            print(f"  NO type-1 polygons within 60m! Other PBW near: {list(types_near)[:6]}")
            continue

        for frac in (0.25, 0.5, 0.75):
            d = frac * ls.length
            pt = ls.interpolate(d)
            pt_a = ls.interpolate(max(0.0, d - 2.0))
            pt_b = ls.interpolate(min(ls.length, d + 2.0))
            dx, dy = pt_b.x - pt_a.x, pt_b.y - pt_a.y
            norm = (dx * dx + dy * dy) ** 0.5
            if norm == 0:
                continue
            dx, dy = dx / norm, dy / norm
            ivs = transect_intervals(pt, dx, dy, union_t1, half_len=80.0)
            print(f"  frac={frac:.2f}: intervals={ivs}")


if __name__ == "__main__":
    main()
