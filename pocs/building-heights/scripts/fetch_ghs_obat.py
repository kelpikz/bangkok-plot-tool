"""Find exact GHS-OBAT Thailand GPKG/CSV files in V1-0/ and download GPKG for Thailand."""

import re
import sys
from pathlib import Path
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

OUT_DIR = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\ghs_obat")
OUT_DIR.mkdir(parents=True, exist_ok=True)

s = requests.Session()
s.headers["User-Agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) bangkok-building-heights-probe/1.0"

gpkg_idx = "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_GPKG_GLOBE_R2024A/V1-0/"
csv_idx = "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_CSV_GLOBE_R2024A/V1-0/"

for label, url in [("GPKG V1-0", gpkg_idx), ("CSV V1-0", csv_idx)]:
    r = s.get(url, timeout=30)
    print(f"=== {label}: {r.status_code} ===")
    matches = re.findall(r'<a href="([^"]*THA[^"]*)"[^>]*>[^<]+</a>\s*[^\n]*', r.text, re.I)
    for line in r.text.splitlines():
        if "THA" in line.upper():
            print(" ", line.strip())

# Download Thailand GPKG zip(s)
r = s.get(gpkg_idx, timeout=30)
tha_files = re.findall(r'href="([^"]*THA[^"]*\.zip)"', r.text, re.I)
print("\nThailand GPKG files to download:", tha_files)

for fname in tha_files:
    furl = gpkg_idx + fname
    rh = s.head(furl, timeout=20)
    sz = int(rh.headers.get("Content-Length", 0))
    print(f"  HEAD {fname}: status={rh.status_code}, size={sz/1e6:.2f} MB")
    dst = OUT_DIR / fname
    if dst.exists() and dst.stat().st_size == sz and sz > 0:
        print(f"  Already cached: {dst}")
        continue
    if sz > 1_500_000_000:
        print(f"  WARNING: {fname} > 1.5 GB, skipping full download")
        continue
    print(f"  Downloading {fname} ...", flush=True)
    with s.get(furl, stream=True, timeout=(20, 120)) as resp:
        resp.raise_for_status()
        tmp = dst.with_suffix(".zip.part")
        with tmp.open("wb") as f:
            for chunk in resp.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    f.write(chunk)
        tmp.replace(dst)
    print(f"  Saved {dst} ({dst.stat().st_size/1e6:.2f} MB)")
