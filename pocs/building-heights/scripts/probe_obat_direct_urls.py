"""Test direct GHS-OBAT THA URLs and GHS-BUILT-H download links."""

import re
import sys
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
s = requests.Session()
s.headers["User-Agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) bangkok-building-heights-probe/1.0"

candidates = []
for host in ["https://cidportal.jrc.ec.europa.eu", "https://jeodpp.jrc.ec.europa.eu"]:
    base = f"{host}/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A"
    for sub, kind in [("GHS_OBAT_GPKG_GLOBE_R2024A", "GPKG"), ("GHS_OBAT_CSV_GLOBE_R2024A", "CSV")]:
        for name in [
            f"GHS_OBAT_{kind}_THA_E2020_R2024A_V1_0.zip",
            f"GHS_OBAT_{kind}_THA_E2020_R2024A_V1_0.{kind.lower()}",
            f"GHS_OBAT_{kind}_THA_E2020_R2024A_V1_0/",
            f"GHS_OBAT_{kind}_GLOBE_R2024A_THA_V1_0.zip",
            f"GHS_OBAT_THA_E2020_R2024A_V1_0.zip",
            f"THA/GHS_OBAT_{kind}_THA_E2020_R2024A_V1_0.zip",
            f"THA.zip",
        ]:
            candidates.append(f"{base}/{sub}/{name}")

print("=== 1. Testing direct GHS-OBAT THA URLs ===")
for u in candidates:
    try:
        r = s.head(u, timeout=12, allow_redirects=True)
        print(f"  {r.status_code} | len={r.headers.get('Content-Length')} | {u} -> {r.url}")
    except Exception as e:
        print(f"  ERR ({type(e).__name__}) | {u}")

print("\n=== 2. Checking code.europa.eu building-data-integrator tree ===")
try:
    r = s.get("https://code.europa.eu/jrc-ghsl/building-data-integrator/-/tree/main", timeout=15)
    print("GitLab tree status:", r.status_code)
    files = re.findall(r'building-data-integrator/-/blob/main/([^"]+)', r.text)
    print("Files:", sorted(set(files)))
except Exception as e:
    print("GitLab ERR:", e)

print("\n=== 3. Checking Copernicus GHS-BUILT-H download.php?ds=builtH ===")
try:
    r = s.get("https://human-settlement.emergency.copernicus.eu/download.php?ds=builtH", timeout=20)
    print("download.php status:", r.status_code, "len:", len(r.text))
    urls = re.findall(r'https?://[^\s"\'<>]+BUILT_H[^\s"\'<>]*', r.text, re.I)
    print("BUILT_H urls:", sorted(set(urls))[:20])
    # Also check any OBAT / download links on download.php
    all_ftp = re.findall(r'https?://[^\s"\'<>]+jrc-opendata[^\s"\'<>]*', r.text, re.I)
    print("jrc-opendata urls:", sorted(set(all_ftp))[:20])
except Exception as e:
    print("download.php ERR:", e)

print("\n=== 4. Checking Sciencedirect / EuropePMC / Crossref metadata for GHS-OBAT paper ===")
try:
    r = s.get("https://api.crossref.org/works/10.1016/j.dib.2025.111751", timeout=15)
    print("Crossref status:", r.status_code)
    if r.status_code == 200:
        msg = r.json()["message"]
        print("  Title:", msg.get("title"))
        print("  Links:", msg.get("link"))
except Exception as e:
    print("Crossref ERR:", e)
