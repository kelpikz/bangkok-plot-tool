"""Fetch GlobalBuildingAtlas LoD1 Bangkok buildings via DuckDB/HTTP range reads on data.source.coop."""

import json
import sys
from pathlib import Path
import duckdb

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
EXT_DIR = DATA / "extensions"
OUT_DIR = DATA / "global_building_atlas"
OUT_DIR.mkdir(parents=True, exist_ok=True)

URL = "https://data.source.coop/tge-labs/globalbuildingatlas-lod1/e100_n15_e105_n10.parquet"
con = duckdb.connect(config={"extension_directory": str(EXT_DIR), "threads": 4})
con.execute("LOAD httpfs; LOAD spatial")

print("Describing GBA parquet ...", flush=True)
desc = con.execute(f"DESCRIBE SELECT * FROM read_parquet('{URL}')").fetchall()
print("Schema:", desc, flush=True)

# Check coordinate system on 1 sample row
row = con.execute(f"SELECT * EXCLUDE (geometry), ST_AsText(ST_Centroid(geometry)) FROM read_parquet('{URL}') LIMIT 1").fetchall()
print("Sample:", row, flush=True)
