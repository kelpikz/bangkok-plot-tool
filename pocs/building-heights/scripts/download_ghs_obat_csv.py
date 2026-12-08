"""Download official GHS-OBAT R2024A Thailand CSV archive (~1.2 GiB)."""

import sys
from pathlib import Path
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

OUT_DIR = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\ghs_obat")
OUT_DIR.mkdir(parents=True, exist_ok=True)

URL = "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_CSV_GLOBE_R2024A/V1-0/GHS_OBAT_CSV_THA_E2020_R2024A_V1_0.zip"
DST = OUT_DIR / "GHS_OBAT_CSV_THA_E2020_R2024A_V1_0.zip"

s = requests.Session()
s.headers["User-Agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) bangkok-building-heights-probe/1.0"

rh = s.head(URL, timeout=20)
sz = int(rh.headers.get("Content-Length", 0))
print(f"HEAD {DST.name}: status={rh.status_code}, size={sz} bytes ({sz/1e6:.2f} MB)")

if DST.exists() and DST.stat().st_size == sz and sz > 0:
    print("Already downloaded completely.")
else:
    print("Downloading ...", flush=True)
    with s.get(URL, stream=True, timeout=(20, 120)) as r:
        r.raise_for_status()
        tmp = DST.with_suffix(".zip.part")
        done = 0
        with tmp.open("wb") as f:
            for chunk in r.iter_content(chunk_size=2 * 1024 * 1024):
                if chunk:
                    f.write(chunk)
                    done += len(chunk)
                    if done % (100 * 1024 * 1024) < 2 * 1024 * 1024:
                        print(f"  {done/1e6:.1f} MB / {sz/1e6:.1f} MB", flush=True)
        tmp.replace(DST)
    print(f"Saved {DST.name}: {DST.stat().st_size} bytes ({DST.stat().st_size/1e6:.2f} MB)")
