"""Download Microsoft Global ML (2 quadkeys) and 3D-GloBFP (2 Bangkok grids) with progress."""

import sys
from pathlib import Path
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
DATA = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data")


def download_file(url, dst_path):
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    rh = requests.head(url, timeout=20, allow_redirects=True, headers={"User-Agent": "bangkok-building-heights-probe/1.0"})
    sz = int(rh.headers.get("Content-Length", 0))
    if dst_path.exists() and sz > 0 and dst_path.stat().st_size == sz:
        print(f"Cached: {dst_path.name} ({sz/1e6:.2f} MB)", flush=True)
        return
    print(f"Downloading {dst_path.name} ({sz/1e6:.2f} MB) ...", flush=True)
    with requests.get(url, stream=True, timeout=(20, 120), headers={"User-Agent": "bangkok-building-heights-probe/1.0"}) as r:
        r.raise_for_status()
        tmp = dst_path.with_suffix(dst_path.suffix + ".part")
        done = 0
        next_log = 25 * 1024 * 1024
        with tmp.open("wb") as f:
            for chunk in r.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    f.write(chunk)
                    done += len(chunk)
                    if done >= next_log:
                        print(f"  {dst_path.name}: {done/1e6:.1f} / {sz/1e6:.1f} MB", flush=True)
                        next_log += 25 * 1024 * 1024
        tmp.replace(dst_path)
    print(f"Saved {dst_path.name} ({dst_path.stat().st_size/1e6:.2f} MB)", flush=True)


TASKS = [
    (
        DATA / "microsoft_ml" / "thailand_qk_132203310.csv.gz",
        "https://bfppub.z5.web.core.windows.net/2026-11-12/global-buildings.geojsonl/RegionName=Thailand/quadkey=132203310/part-00000-4b4e6876-7466-49a9-940f-834dab87ccde.c000.csv.gz",
    ),
    (
        DATA / "microsoft_ml" / "thailand_qk_132203311.csv.gz",
        "https://bfppub.z5.web.core.windows.net/2026-11-12/global-buildings.geojsonl/RegionName=Thailand/quadkey=132203311/part-00138-4b4e6876-7466-49a9-940f-834dab87ccde.c000.csv.gz",
    ),
    (
        DATA / "3d_globfp" / "2089_100.0_12.5_101.25_13.75_TH.zip",
        "https://ndownloader.figshare.com/files/54098081",
    ),
    (
        DATA / "3d_globfp" / "2087_100.0_13.75_101.25_15.0_TH.zip",
        "https://ndownloader.figshare.com/files/54098096",
    ),
]

for dst, url in TASKS:
    download_file(url, dst)
