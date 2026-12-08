"""Inspect existing Overture outputs in data-probe (read-only)."""

import json
import sys
from pathlib import Path
import duckdb

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

SILOM_GEOJSON = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson")
BMA_PARQUET = Path(r"E:\Projects\generalistMachines\pocs\data-probe\out\bma_buildings.parquet")

with SILOM_GEOJSON.open(encoding="utf-8") as f:
    gj = json.load(f)

feats = gj["features"]
print(f"silom_buildings.geojson count: {len(feats)}")
with_h = [x for x in feats if x["properties"]["height"] is not None]
with_fl = [x for x in feats if x["properties"]["num_floors"] is not None]
print(f"with height: {len(with_h)}, with num_floors: {len(with_fl)}")

by_src = {}
for x in feats:
    for s in x["properties"].get("source_datasets") or ["(none)"]:
        by_src[s] = by_src.get(s, 0) + 1
print("silom source_datasets counts:", by_src)

print("\nNamed or tall buildings in Silom geojson:")
for x in feats:
    p = x["properties"]
    name = (p.get("names") or {}).get("primary")
    h = p.get("height")
    fl = p.get("num_floors")
    if h is not None or (fl is not None and fl >= 25) or (name and any(k in name.lower() for k in [
        "maha", "empire", "bank", "met", "square", "united", "jewelry", "state",
        "baiyoke", "ritz", "icon", "taniya", "cp", "zuellig", "q.house", "u chu",
        "charn", "abdulrahim", "sathorn", "silom", "bangkok", "standard", "trinity",
        "arya", "dusit", "saladaeng", "bualuang"
    ])):
        coords = x["geometry"]["coordinates"]
        c0 = coords[0][0] if x["geometry"]["type"] == "Polygon" else (coords[0][0][0] if x["geometry"]["type"] == "MultiPolygon" else coords)
        print(f"  {p['id']} | {name} | class={p.get('class')} | h={h} | fl={fl} | src={p.get('source_datasets')} | pt={c0}")

con = duckdb.connect()
print("\nbma_buildings.parquet schema:")
print(con.execute(f"DESCRIBE SELECT * FROM read_parquet('{BMA_PARQUET.as_posix()}')").fetchall())
print("bma_buildings.parquet stats:")
print(con.execute(f"""
    SELECT count(*), count(height), count(num_floors),
           count(height) FILTER (WHERE num_floors IS NOT NULL)
    FROM read_parquet('{BMA_PARQUET.as_posix()}')
""").fetchall())
