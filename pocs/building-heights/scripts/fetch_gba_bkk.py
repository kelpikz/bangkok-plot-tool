"""Extract Silom, Bang Na, and reference areas from GlobalBuildingAtlas Parquet on Source Cooperative."""

import sys
import time
from pathlib import Path
import duckdb

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")
EXT_DIR = DATA / "extensions"
OUT_DIR = DATA / "global_building_atlas"
OUT_DIR.mkdir(parents=True, exist_ok=True)
OUT_PQ = OUT_DIR / "gba_bkk.parquet"

URL = "https://data.source.coop/tge-labs/globalbuildingatlas-lod1/e100_n15_e105_n10.parquet"
con = duckdb.connect(config={"extension_directory": str(EXT_DIR), "threads": 4})
con.execute("LOAD httpfs; LOAD spatial")
con.execute("SET enable_object_cache=true; SET enable_http_metadata_cache=true")

t0 = time.perf_counter()
print("Querying GlobalBuildingAtlas for Bangkok test boxes and refs ...", flush=True)
con.execute(f"""
    COPY (
        SELECT id, source, height, var, region, bbox, geometry
        FROM read_parquet('{URL}')
        WHERE (bbox.xmax >= 100.514 AND bbox.ymax >= 13.716 AND bbox.xmin <= 100.543 AND bbox.ymin <= 13.730)
           OR (bbox.xmax >= 100.538 AND bbox.ymax >= 13.752 AND bbox.xmin <= 100.543 AND bbox.ymin <= 13.757)
           OR (bbox.xmax >= 100.598 AND bbox.ymax >= 13.658 AND bbox.xmin <= 100.617 AND bbox.ymin <= 13.686)
    ) TO '{OUT_PQ.as_posix()}' (FORMAT PARQUET, COMPRESSION ZSTD)
""")
dt = time.perf_counter() - t0
cnt = con.execute(f"SELECT count(*) FROM read_parquet('{OUT_PQ.as_posix()}')").fetchone()[0]
print(f"Saved {cnt:,} GBA features in {dt:.1f}s -> {OUT_PQ.stat().st_size/1e6:.2f} MB", flush=True)
