"""Evaluate GlobalBuildingAtlas LoD1 (data.source.coop Parquet) against Silom, Bang Na, and Reference buildings."""

import json
import sys
from pathlib import Path
import duckdb
import numpy as np
from shapely.geometry import shape
from shapely.strtree import STRtree

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
EXT_DIR = DATA / "extensions"
GBA_PQ = DATA / "global_building_atlas" / "gba_bkk.parquet"
SILOM_OVT = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
BANGNA_OVT = DATA / "overture" / "bangna_buildings.geojson"
REFS_FILE = DATA / "reference_buildings.geojson"

con = duckdb.connect(config={"extension_directory": str(EXT_DIR), "threads": 4})
con.execute("LOAD spatial")

rows = con.execute(f"""
    SELECT id, source, height, var, region, ST_AsGeoJSON(geometry) AS geom_json
    FROM read_parquet('{GBA_PQ.as_posix()}')
""").fetchall()
print(f"Loaded {len(rows):,} GBA buildings from {GBA_PQ.name}")

gba_items = []
src_counts = {}
for gid, src, h, var, reg, gj in rows:
    src_counts[src] = src_counts.get(src, 0) + 1
    gba_items.append((gid, src, h, var, shape(json.loads(gj))))
print("GBA source breakdown:", src_counts)

geoms = [item[4] for item in gba_items]
tree = STRtree(geoms)


def eval_ovt(label, feats, save_name):
    matched = 0
    with_h = 0
    hs = []
    join_map = {}
    for f in feats:
        oid = f["properties"]["id"]
        og = shape(f["geometry"])
        idxs = tree.query(og, predicate="intersects")
        cand = []
        for idx in idxs:
            inter = og.intersection(geoms[idx]).area
            if inter > 0:
                cand.append((inter, gba_items[idx]))
        if cand:
            matched += 1
            best = max(cand, key=lambda x: x[0])[1]
            h = best[2]
            if h is not None and h > 0:
                with_h += 1
                hs.append(float(h))
                join_map[oid] = float(h)
    n = len(feats)
    print(f"=== GlobalBuildingAtlas vs {label} (n={n}) ===")
    print(f"  matched footprints: {matched} ({100*matched/n:.2f}%), with height>0: {with_h} ({100*with_h/n:.2f}%)")
    if hs:
        print(f"  height min/median/p90/max: {np.min(hs):.2f} / {np.median(hs):.2f} / {np.percentile(hs, 90):.2f} / {np.max(hs):.2f}")
    out_dir = DATA / "results"
    out_dir.mkdir(exist_ok=True)
    (out_dir / save_name).write_text(json.dumps(join_map), encoding="utf-8")


silom_feats = json.loads(SILOM_OVT.read_text(encoding="utf-8"))["features"]
bangna_feats = json.loads(BANGNA_OVT.read_text(encoding="utf-8"))["features"]
ref_feats = json.loads(REFS_FILE.read_text(encoding="utf-8"))["features"]

eval_ovt("Silom CBD", silom_feats, "gba_silom_join.json")
eval_ovt("Bang Na", bangna_feats, "gba_bangna_join.json")

print("\n=== GlobalBuildingAtlas Reference Buildings ===")
ref_res = []
for f in ref_feats:
    p = f["properties"]
    og = shape(f["geometry"])
    idxs = tree.query(og, predicate="intersects")
    cand = [(og.intersection(geoms[idx]).area, gba_items[idx]) for idx in idxs if og.intersection(geoms[idx]).area > 0]
    if cand:
        best_area, best = max(cand, key=lambda x: x[0])
        max_h = max((x[1][2] for x in cand if x[1][2] is not None), default=None)
        h = best[2]
        err = (h - p["ref_height_m"]) if h is not None else None
        print(f"  {p['name']:32s} ref={p['ref_height_m']:6.1f} | best={h if h is not None else -1:6.1f} (src={best[1]}, var={best[3]:.1f}) | max_ovlp={max_h if max_h is not None else -1:6.1f} | err={err if err is not None else 0:+6.1f} (n={len(cand)})")
        ref_res.append({"name": p["name"], "ref": p["ref_height_m"], "pred": h, "max_ovlp": max_h, "err": err, "source": best[1], "var": best[3]})
    else:
        print(f"  {p['name']:32s} ref={p['ref_height_m']:6.1f} | NONE")
        ref_res.append({"name": p["name"], "ref": p["ref_height_m"], "pred": None, "err": None})

(DATA / "results" / "gba_refs.json").write_text(json.dumps(ref_res, indent=2), encoding="utf-8")
