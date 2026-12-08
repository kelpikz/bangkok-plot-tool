"""Fetch GlobalBuildingAtlas LoD1 Bangkok extract via DuckDB HTTP range reads."""

import json
import sys
from pathlib import Path
import duckdb

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
EXT_DIR = DATA / "extensions"
gba_dir = DATA / "global_building_atlas"
gba_dir.mkdir(parents=True, exist_ok=True)

gba_parquet_url = "https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/tge-labs/globalbuildingatlas-lod1/e100_n15_e105_n10.parquet"
con = duckdb.connect(config={"extension_directory": str(EXT_DIR), "threads": 4})
con.execute("LOAD httpfs; LOAD spatial; SET s3_region='us-west-2'")

print("1. Inspecting GlobalBuildingAtlas Parquet schema ...", flush=True)
desc = con.execute(f"DESCRIBE SELECT * FROM read_parquet('{gba_parquet_url}')").fetchall()
print("  schema:", desc)

sample = con.execute(f"SELECT * EXCLUDE (geometry), ST_AsText(ST_Centroid(geometry)) FROM read_parquet('{gba_parquet_url}') LIMIT 2").fetchall()
print("  sample rows:", sample)
