"""Find exact GHS-OBAT THA download URL via GitLab API, JRC directories, and JRC report/OBAT metadata."""

import re
import sys
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
s = requests.Session()
s.headers["User-Agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"

print("=== 1. GitLab API for building-data-integrator ===")
try:
    r = s.get("https://code.europa.eu/api/v4/projects/jrc-ghsl%2Fbuilding-data-integrator/repository/tree?recursive=true", timeout=15)
    print("GitLab API:", r.status_code)
    if r.status_code == 200:
        for item in r.json():
            print(" ", item["type"], item["path"])
except Exception as e:
    print("ERR:", e)

print("\n=== 2. JRC Publications Repository (10.2760/4854352) & OBAT landing page text ===")
try:
    r = s.get("https://doi.org/10.2760/4854352", timeout=20, allow_redirects=True)
    print("JRC report:", r.status_code, r.url)
    for m in re.findall(r'https?://[^\s"\'<>]*(?:OBAT|GPKG|THA|GHSL)[^\s"\'<>]*', r.text, re.I)[:20]:
        print("  URL:", m)
except Exception as e:
    print("ERR:", e)

print("\n=== 3. Check GHS_OBAT_GLOBE_R2024A directory HTML & subdirs ===")
for url in [
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_GPKG_GLOBE_R2024A/THA/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_CSV_GLOBE_R2024A/THA/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_GPKG_GLOBE_R2024A/V1-0/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_GPKG_GLOBE_R2024A/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_CSV_GLOBE_R2024A/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_H_GLOBE_R2023A/",
]:
    try:
        r = s.get(url, timeout=30)
        print(f"GET {url} -> {r.status_code} (len={len(r.text)})")
        if r.status_code == 200:
            hrefs = [x for x in re.findall(r'href="([^"]+)"', r.text) if not x.startswith("?") and not x.startswith("/")]
            tha = [x for x in hrefs if "tha" in x.lower() or "v1" in x.lower() or "obat" in x.lower() or "built" in x.lower()]
            print("  matching hrefs:", tha[:30])
            if not tha:
                print("  sample hrefs:", hrefs[:20])
    except Exception as e:
        print(f"GET {url} ERR: {e}")

print("\n=== 4. Check JRC Data Catalogue resource/HTML for OBAT ===")
try:
    r = s.get("https://data.jrc.ec.europa.eu/dataset/f41a22f1-5741-4c41-86eb-6384654f6927", timeout=20)
    print("JRC dataset page:", r.status_code)
    for line in r.text.splitlines():
        if any(k in line.lower() for k in ["obat", "gpkg", "csv", "tha", "file", "naming"]):
            clean = re.sub(r'<[^>]+>', ' ', line).strip()
            if clean and len(clean) < 300:
                print(" ", clean)
except Exception as e:
    print("ERR:", e)
