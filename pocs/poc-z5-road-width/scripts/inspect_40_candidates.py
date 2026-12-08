"""Check why some roads had empty or sliver transects in BMA_Property2566/7 and find 40 well-spread roads.

Run: E:/Projects/generalistMachines/pocs/building-heights/.venv/Scripts/python.exe -I inspect_40_candidates.py
"""
from __future__ import annotations

import json
import pathlib
import sys

import pyproj
from shapely.geometry import LineString, Point, shape
from shapely.ops import transform, unary_union
from shapely.strtree import STRtree

sys.stdout.reconfigure(encoding="utf-8")

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
to_utm = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:32647", always_xy=True).transform


def load(name: str) -> list[dict]:
    return json.loads((DATA_DIR / name).read_text(encoding="utf-8"))["features"]


def main() -> None:
    r0 = load("road_bma_0.geojson")
    r1 = load("road_bma_1.geojson")
    pw = load("bma_public_way_layer7.geojson")

    pw_t1 = []
    pw_t1_props = []
    pw_all = []
    pw_all_props = []
    for f in pw:
        g = shape(f["geometry"])
        if not g.is_valid:
            g = g.buffer(0)
        gu = transform(to_utm, g)
        pw_all.append(gu)
        pw_all_props.append(f["properties"])
        if str(f["properties"].get("PBW_TYPE")) == "1":
            pw_t1.append(gu)
            pw_t1_props.append(f["properties"])

    tree_t1 = STRtree(pw_t1)
    tree_all = STRtree(pw_all)

    # Check how often the midpoint (or 25/50/75%) of ROAD_BMA falls inside a type-1 polygon
    for label, feats in [("L0", r0), ("L1", r1)]:
        n_valid_w = 0
        mid_inside_t1 = 0
        any3_inside_t1 = 0
        any3_within5m_t1 = 0
        for f in feats:
            w = f["properties"].get("ROAD_WIDTH")
            if w is None or w <= 0 or w > 100:
                continue
            n_valid_w += 1
            gu = transform(to_utm, shape(f["geometry"]))
            ls = max(gu.geoms, key=lambda x: x.length) if gu.geom_type == "MultiLineString" else gu
            pts = [ls.interpolate(frac * ls.length) for frac in (0.25, 0.5, 0.75)]
            in_flags = [len(tree_t1.query(p, predicate="intersects")) > 0 for p in pts]
            near_flags = [len(tree_t1.query(p.buffer(5.0), predicate="intersects")) > 0 for p in pts]
            if in_flags[1]:
                mid_inside_t1 += 1
            if any(in_flags):
                any3_inside_t1 += 1
            if any(near_flags):
                any3_within5m_t1 += 1
        print(
            f"{label}: valid_w={n_valid_w} | mid_in_t1={mid_inside_t1} ({100*mid_inside_t1/n_valid_w:.1f}%) "
            f"| any3_in_t1={any3_inside_t1} ({100*any3_inside_t1/n_valid_w:.1f}%) "
            f"| any3_5m_t1={any3_within5m_t1} ({100*any3_within5m_t1/n_valid_w:.1f}%)"
        )

    # Check specific districts: มีนบุรี and บางแค small soi where mid IS inside type-1 vs not
    for dist in ["มีนบุรี", "บางแค"]:
        print(f"\n--- {dist} small soi (ROAD_WIDTH <= 12) ---")
        cnt = 0
        for lid, feats in [(0, r0), (1, r1)]:
            for f in feats:
                p = f["properties"]
                if p.get("DISTRICT_NAME") != dist:
                    continue
                w = p.get("ROAD_WIDTH")
                if w is None or w <= 0 or w > 12:
                    continue
                gu = transform(to_utm, shape(f["geometry"]))
                ls = max(gu.geoms, key=lambda x: x.length) if gu.geom_type == "MultiLineString" else gu
                if ls.length < 80:
                    continue
                pts = [ls.interpolate(frac * ls.length) for frac in (0.25, 0.5, 0.75)]
                in_cnt = sum(1 for pt in pts if len(tree_t1.query(pt.buffer(3.0), predicate="intersects")) > 0)
                if in_cnt >= 2:
                    print(f"  L{lid} OID={p['OBJECTID']} {p['ROAD_NAME']} w={w} surf={p.get('SURFACE_WIDTH')} len={ls.length:.0f}m in_cnt={in_cnt}")
                    cnt += 1
                    if cnt >= 12:
                        break
            if cnt >= 12:
                break

    # Also inspect Bang Na-Trat L1 OID 9777 and Ratchadaphisek L0 OIDs (335, 336, 488, 602, 753, 755)
    print("\n--- Ratchadaphisek & Bang Na-Trat & Rama IV check ---")
    for lid, feats in [(0, r0), (1, r1)]:
        for f in feats:
            p = f["properties"]
            rn = p.get("ROAD_NAME") or ""
            if any(k in rn for k in ["รัชดาภิเษก", "บางนา-ตราด", "พระรามที่ 4"]) and (lid == 0 or p.get("OBJECTID") == 9777):
                gu = transform(to_utm, shape(f["geometry"]))
                ls = max(gu.geoms, key=lambda x: x.length) if gu.geom_type == "MultiLineString" else gu
                pts = [ls.interpolate(frac * ls.length) for frac in (0.2, 0.4, 0.5, 0.6, 0.8)]
                hits = [len(tree_t1.query(pt.buffer(5.0), predicate="intersects")) for pt in pts]
                print(f"  L{lid} OID={p['OBJECTID']} {rn} ({p.get('DISTRICT_NAME')}) w={p.get('ROAD_WIDTH')} len={ls.length:.0f}m 5pt_hits={hits}")


if __name__ == "__main__":
    main()
