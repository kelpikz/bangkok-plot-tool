"""Explore fetched BMA road and public-way layers and find candidate segments for the 40-road benchmark.

Run with building-heights venv python -I (has shapely, pyproj, numpy):
  E:/Projects/generalistMachines/pocs/building-heights/.venv/Scripts/python.exe -I explore_layers.py
"""
from __future__ import annotations

import json
import pathlib
import sys
from collections import Counter

import pyproj
from shapely.geometry import shape
from shapely.ops import transform
from shapely.strtree import STRtree

sys.stdout.reconfigure(encoding="utf-8")

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

to_utm = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:32647", always_xy=True).transform


def load_geojson(name: str) -> dict:
    return json.loads((DATA_DIR / name).read_text(encoding="utf-8"))


def main() -> None:
    r0 = load_geojson("road_bma_0.geojson")["features"]
    r1 = load_geojson("road_bma_1.geojson")["features"]
    pw = load_geojson("bma_public_way_layer7.geojson")["features"]

    print(f"ROAD_BMA/0: {len(r0)} features")
    print(f"ROAD_BMA/1: {len(r1)} features")
    print(f"BMA_Property2566/7: {len(pw)} features")

    # Inspect PBW_TYPE breakdown
    pbw_counts = Counter()
    pbw_names = {}
    for f in pw:
        p = f["properties"]
        t = (p.get("PBW_TYPE"), p.get("PARCELTYPE"))
        pbw_counts[t] += 1
        pbw_names.setdefault(t, Counter())[p.get("PBW_NAME")] += 1
    print("\n--- BMA_Property2566/7 (PBW_TYPE, PARCELTYPE) counts ---")
    for k, cnt in pbw_counts.most_common():
        top_names = pbw_names[k].most_common(5)
        print(f"  {k}: {cnt} | top PBW_NAME: {top_names}")

    # Build STRtree on all public-way polygons in UTM, and also PBW_TYPE=='1'
    pw_geoms_all = []
    pw_props_all = []
    pw_geoms_type1 = []
    for f in pw:
        g = shape(f["geometry"])
        if not g.is_valid:
            g = g.buffer(0)
        gu = transform(to_utm, g)
        pw_geoms_all.append(gu)
        pw_props_all.append(f["properties"])
        if str(f["properties"].get("PBW_TYPE")) == "1":
            pw_geoms_type1.append(gu)

    tree_all = STRtree(pw_geoms_all)
    tree_t1 = STRtree(pw_geoms_type1)
    print(f"\nValid UTM public-way polygons: all={len(pw_geoms_all)}, type1={len(pw_geoms_type1)}")

    # Check coverage of road_bma_0 and road_bma_1 against type1 polygons (within 25m buffer)
    for label, feats in [("layer0", r0), ("layer1", r1)]:
        hit_t1 = 0
        hit_all = 0
        valid_w = 0
        for f in feats:
            w = f["properties"].get("ROAD_WIDTH")
            if w is not None and 0 < w <= 100:
                valid_w += 1
            gu = transform(to_utm, shape(f["geometry"]))
            buf = gu.buffer(15.0)
            if len(tree_t1.query(buf, predicate="intersects")) > 0:
                hit_t1 += 1
            if len(tree_all.query(buf, predicate="intersects")) > 0:
                hit_all += 1
        print(
            f"Coverage {label}: total={len(feats)}, valid_width(0<w<=100)={valid_w}, "
            f"near_type1(15m)={hit_t1} ({100*hit_t1/len(feats):.1f}%), "
            f"near_any_pbw(15m)={hit_all} ({100*hit_all/len(feats):.1f}%)"
        )

    # Search for requested named roads
    queries = [
        ("Silom", lambda p: "สีลม" in (p.get("ROAD_NAME") or "")),
        ("Sathorn", lambda p: "สาทร" in (p.get("ROAD_NAME") or "")),
        ("Rama IV", lambda p: "พระราม" in (p.get("ROAD_NAME") or "") and ("4" in (p.get("ROAD_NAME") or "") or "๔" in (p.get("ROAD_NAME") or "") or "ที่ 4" in (p.get("ROAD_NAME") or ""))),
        ("Sukhumvit 11", lambda p: "สุขุมวิท" in (p.get("ROAD_NAME") or "") and "11" in (p.get("ROAD_NAME") or "")),
        ("Sukhumvit 24", lambda p: "สุขุมวิท" in (p.get("ROAD_NAME") or "") and "24" in (p.get("ROAD_NAME") or "")),
        ("Ratchadaphisek", lambda p: "รัชดาภิเษก" in (p.get("ROAD_NAME") or "")),
        ("Bang Na-Trat", lambda p: any(k in (p.get("ROAD_NAME") or "") for k in ["บางนา", "เทพรัตน"])),
        ("Min Buri soi", lambda p: (p.get("DISTRICT_NAME") or "") == "มีนบุรี" and "ซอย" in (p.get("ROAD_NAME") or "")),
        ("Bang Khae soi", lambda p: (p.get("DISTRICT_NAME") or "") == "บางแค" and "ซอย" in (p.get("ROAD_NAME") or "")),
    ]

    all_roads = [(0, f) for f in r0] + [(1, f) for f in r1]
    print("\n--- Matching candidate roads ---")
    for qname, pred in queries:
        matches = []
        for lid, f in all_roads:
            p = f["properties"]
            if pred(p):
                gu = transform(to_utm, shape(f["geometry"]))
                n_t1 = len(tree_t1.query(gu.buffer(15.0), predicate="intersects"))
                n_all = len(tree_all.query(gu.buffer(15.0), predicate="intersects"))
                matches.append((
                    lid,
                    p.get("OBJECTID"),
                    p.get("ROAD_NAME"),
                    p.get("DISTRICT_NAME"),
                    p.get("ROAD_WIDTH"),
                    p.get("SURFACE_WIDTH"),
                    p.get("ROAD_LANE"),
                    round(gu.length, 1),
                    n_t1,
                    n_all,
                ))
        print(f"\n[{qname}] {len(matches)} matches:")
        for m in matches[:15]:
            print(" ", m)


if __name__ == "__main__":
    main()
