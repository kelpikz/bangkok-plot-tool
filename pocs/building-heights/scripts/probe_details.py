"""Fetch detailed manifests, READMEs, and download links for all candidate datasets."""

import json
import re
import sys
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

s = requests.Session()
s.headers["User-Agent"] = "bangkok-building-heights-probe/1.0"

print("=== 1. Copernicus GHSL datasets.php OBAT / BUILT_H / R2025 / R2026 links ===")
try:
    r = s.get("https://human-settlement.emergency.copernicus.eu/datasets.php", timeout=30)
    html = r.text
    for m in re.finditer(r'(?i)(obat|built[-_ ]?h|r2024a|r2025a|r2026)', html):
        start = max(0, m.start() - 120)
        end = min(len(html), m.end() + 180)
        snippet = re.sub(r'\s+', ' ', html[start:end])
        if any(k in snippet.lower() for k in ['href', 'obat', 'built_h', 'ghs-obat']):
            print("  SNIPPET:", snippet)
except Exception as e:
    print("  ERR:", e)

print("\n=== 2. Google Open Buildings 2.5D manifests & geotiffs prefixes ===")
for prefix in ["v1/manifests/", "v1/geotiffs/"]:
    try:
        r = s.get(f"https://storage.googleapis.com/open-buildings-temporal-data/?prefix={prefix}&delimiter=/&max-keys=100", timeout=30)
        print(f"Prefix {prefix}: status={r.status_code}")
        print(r.text[:2500])
    except Exception as e:
        print("  ERR:", e)

print("\n=== 3. Microsoft Global ML Building Footprints README ===")
try:
    r = s.get("https://raw.githubusercontent.com/microsoft/GlobalMLBuildingFootprints/main/README.md", timeout=30)
    print(r.text)
except Exception as e:
    print("  ERR:", e)

print("\n=== 4. GlobalBuildingAtlas GitHub README ===")
try:
    r = s.get("https://raw.githubusercontent.com/zhu-xlab/GlobalBuildingAtlas/main/README.md", timeout=30)
    print(r.text)
except Exception as e:
    print("  ERR:", e)

print("\n=== 5. Zenodo 3D-GloBFP (11397014) & GBHM (13285154 / 13285155) ===")
for zid in ["11397014", "13285154", "13285155"]:
    try:
        r = s.get(f"https://zenodo.org/api/records/{zid}", timeout=30)
        print(f"Zenodo {zid}: status={r.status_code}")
        if r.status_code == 200:
            d = r.json()
            print("  Title:", d.get("metadata", {}).get("title"))
            print("  License:", d.get("metadata", {}).get("license"))
            for f in d.get("files", [])[:15]:
                print("   File:", f.get("key"), f.get("size"), f.get("links", {}).get("self"))
    except Exception as e:
        print("  ERR:", e)

print("\n=== 6. DLR WSF3D download directory ===")
for u in [
    "https://download.geoservice.dlr.de/WSF3D/",
    "https://download.geoservice.dlr.de/WSF3D/files/",
    "https://geoservice.dlr.de/web/maps/wsf:wsf3d",
]:
    try:
        r = s.get(u, timeout=25)
        print(u, "->", r.status_code, len(r.text))
        if r.status_code == 200:
            print(r.text[:1500])
    except Exception as e:
        print(u, "ERR:", e)
