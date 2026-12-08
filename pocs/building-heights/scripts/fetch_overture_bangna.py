"""Fetch Overture 2026-11-18.0 buildings (Bang Na, external refs) and building_part (Silom, Bang Na, refs)."""

import json
import sys
from pathlib import Path
import duckdb

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

OUT_DIR = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\overture")
OUT_DIR.mkdir(parents=True, exist_ok=True)
EXT_DIR = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\extensions")

BUILDING_URL = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=buildings/type=building/part-00354-d3bd0721-d632-54ee-bcf5-84610d1a4530-c000.zstd.parquet"
PART_URL = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=buildings/type=building_part/part-00000-74dfba53-4a2a-5d69-a83d-c508588c736e-c000.zstd.parquet"

BOXES = {
    "bangna": (100.600, 13.660, 100.615, 13.675),
    "ref_state_tower": (100.515, 13.720, 100.519, 13.7235),
    "ref_baiyoke_ii": (100.5385, 13.7525, 100.5425, 13.7565),
    "ref_66_tower": (100.608, 13.6805, 100.612, 13.6845),
    "ref_jewelry_tc": (100.5185, 13.7215, 100.5215, 13.7245),
}

con = duckdb.connect(config={"extension_directory": str(EXT_DIR), "threads": 4})
con.execute("LOAD httpfs; LOAD spatial; SET s3_region='us-west-2'")

for label, (w, s, e, n) in BOXES.items():
    out_gj = OUT_DIR / f"{label}_buildings.geojson"
    if out_gj.exists() and out_gj.stat().st_size > 50:
        print(f"{label}: cached")
        continue
    rows = con.execute(f"""
        SELECT id, ST_AsGeoJSON(geometry) AS geom_json, height, num_floors,
               names.primary AS primary_name, class,
               list_distinct(list_transform(sources, lambda src: src.dataset)) AS source_datasets,
               sources
        FROM read_parquet('{BUILDING_URL}')
        WHERE bbox.xmax >= {w} AND bbox.ymax >= {s} AND bbox.xmin <= {e} AND bbox.ymin <= {n}
        ORDER BY id
    """).fetchall()
    feats = []
    for row_id, geom_json, h, fl, pname, cls, sds, srcs in rows:
        feats.append({
            "type": "Feature",
            "id": row_id,
            "geometry": json.loads(geom_json),
            "properties": {
                "id": row_id,
                "height": h,
                "num_floors": fl,
                "names": {"primary": pname},
                "class": cls,
                "source_datasets": sorted(sds or []),
                "sources": [{"dataset": x["dataset"], "record_id": x["record_id"]} for x in (srcs or [])],
            },
        })
    out_gj.write_text(json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False), encoding="utf-8")
    print(f"{label}: {len(feats)} buildings -> {out_gj.name}")

# Also fetch building_part for Silom, Bang Na, and external refs
part_boxes = {
    "silom": (100.525, 13.718, 100.540, 13.728),
    **BOXES,
}
for label, (w, s, e, n) in part_boxes.items():
    out_gj = OUT_DIR / f"{label}_building_parts.geojson"
    if out_gj.exists() and out_gj.stat().st_size > 10:
        print(f"{label} parts: cached")
        continue
    rows = con.execute(f"""
        SELECT id, building_id, ST_AsGeoJSON(geometry) AS geom_json, height, num_floors,
               names.primary AS primary_name
        FROM read_parquet('{PART_URL}')
        WHERE bbox.xmax >= {w} AND bbox.ymax >= {s} AND bbox.xmin <= {e} AND bbox.ymin <= {n}
        ORDER BY id
    """).fetchall()
    feats = []
    for pid, bid, geom_json, h, fl, pname in rows:
        feats.append({
            "type": "Feature",
            "id": pid,
            "geometry": json.loads(geom_json),
            "properties": {
                "id": pid,
                "building_id": bid,
                "height": h,
                "num_floors": fl,
                "names": {"primary": pname},
            },
        })
    out_gj.write_text(json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False), encoding="utf-8")
    print(f"{label} parts: {len(feats)} building_parts -> {out_gj.name}")
