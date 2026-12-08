"""Check GHS-BUILT-H R2023A tile URLs and BKK_BHE Google Drive file size/access."""

import re
import sys
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
s = requests.Session()
s.headers["User-Agent"] = "Mozilla/5.0 bangkok-probe/1.0"

print("=== 1. GHS-BUILT-H R2023A (4326_3ss & 54009_100) ===")
for u in [
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_H_GLOBE_R2023A/GHS_BUILT_H_AGBH_E2018_GLOBE_R2023A_4326_3ss/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_H_GLOBE_R2023A/GHS_BUILT_H_AGBH_E2018_GLOBE_R2023A_4326_3ss/V1-0/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_H_GLOBE_R2023A/GHS_BUILT_H_ANBH_E2018_GLOBE_R2023A_4326_3ss/V1-0/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_H_GLOBE_R2023A/GHS_BUILT_H_AGBH_E2018_GLOBE_R2023A_54009_100/V1-0/",
]:
    try:
        r = s.get(u, timeout=20)
        print(u, "->", r.status_code, len(r.text))
        if r.status_code == 200:
            hrefs = [x for x in re.findall(r'href="([^"]+)"', r.text) if not x.startswith("?") and not x.startswith("/")]
            print("  sample:", [x for x in hrefs if "tiles" in x.lower() or "zip" in x.lower() or "tif" in x.lower()][:15])
    except Exception as e:
        print(u, "ERR:", e)

print("\n=== 2. BKK_BHE Google Drive file check ===")
gd_url = "https://drive.google.com/uc?export=download&id=1HRTZ9KrcMgaasNsJiVqbTN0swLkGyyt4"
try:
    r = s.head(gd_url, timeout=15, allow_redirects=True)
    print("GDrive HEAD:", r.status_code, r.headers.get("Content-Type"), r.headers.get("Content-Length"), r.url)
    if r.headers.get("Content-Type", "").startswith("text/html"):
        rg = s.get(gd_url, timeout=15)
        m = re.findall(r'(?:filename|confirm|uuid|name="[^"]+" value="[^"]+"|>[^<]+\.zip<|>[^<]+\.gpkg<|>[^<]+\.shp<)', rg.text)
        print("GDrive HTML clues:", m[:20])
        print("GDrive title:", re.findall(r'<title>([^<]+)</title>', rg.text))
except Exception as e:
    print("GDrive ERR:", e)
