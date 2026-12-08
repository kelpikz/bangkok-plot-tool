"""Find exact GHS-OBAT THA download URL, Source Coop GBA Parquet, and WSF3D Bangkok coverage."""

import re
import sys
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
s = requests.Session()
s.headers["User-Agent"] = "bangkok-building-heights-probe/1.0"

print("=== 1. GEE Community Catalog GHS-OBAT index.md ===")
try:
    r = s.get("https://gee-community-catalog.org/projects/ghs_obat/index.md", timeout=20)
    print("status:", r.status_code)
    print(r.text[:3500])
except Exception as e:
    print("ERR:", e)

print("\n=== 2. code.europa.eu/jrc-ghsl/building-data-integrator ===")
for u in [
    "https://code.europa.eu/jrc-ghsl/building-data-integrator/-/raw/main/README.md",
    "https://code.europa.eu/jrc-ghsl/building-data-integrator",
]:
    try:
        r = s.get(u, timeout=20)
        print(u, "->", r.status_code, len(r.text))
        if "README" in u or r.status_code == 200:
            print(r.text[:2000])
    except Exception as e:
        print(u, "ERR:", e)

print("\n=== 3. JRC GHSL OBAT folders (streaming check) ===")
for sub in [
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_COUNTRYSTATS_GLOBE_R2024A/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_GPKG_GLOBE_R2024A/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_CSV_GLOBE_R2024A/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_AGE_GLOBE_R2025A/",
]:
    try:
        print("Fetching:", sub, flush=True)
        r = s.get(sub, timeout=(15, 60), stream=True)
        print("  headers:", r.status_code, r.headers.get("Content-Length"), flush=True)
        chunks = []
        total = 0
        for ch in r.iter_content(chunk_size=65536, decode_unicode=True):
            if ch:
                chunks.append(ch)
                total += len(ch)
            if total > 2_000_000:
                break
        txt = "".join(chunks)
        print(f"  read {len(txt)} chars")
        tha = re.findall(r'href="([^"]*THA[^"]*)"', txt, re.I)
        print("  THA matches:", tha[:20])
        if not tha:
            hrefs = [x for x in re.findall(r'href="([^"]+)"', txt) if not x.startswith("?")]
            print("  Sample hrefs:", hrefs[:20])
    except Exception as e:
        print("  ERR:", e)

print("\n=== 4. Source Cooperative GlobalBuildingAtlas LoD1 ===")
for u in [
    "https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/?prefix=tge-labs/globalbuildingatlas-lod1/&max-keys=50",
    "https://us-west-2.opendata.source.coop/tge-labs/globalbuildingatlas-lod1/e100_n15_e105_n10.parquet",
    "https://data.source.coop/tge-labs/globalbuildingatlas-lod1/e100_n15_e105_n10.parquet",
]:
    try:
        r = s.head(u, timeout=20, allow_redirects=True) if u.endswith(".parquet") else s.get(u, timeout=20)
        print(u, "->", r.status_code, r.headers.get("Content-Length"))
        if not u.endswith(".parquet"):
            print(r.text[:1500])
    except Exception as e:
        print(u, "ERR:", e)

print("\n=== 5. WSF3D README_BuildingHeight.txt, global tif HEAD, and tiles search ===")
r = s.get("https://download.geoservice.dlr.de/WSF3D/files/READMEs/README_BuildingHeight.txt", timeout=20)
print("README_BuildingHeight.txt:\n", r.text[:2000])
rh = s.head("https://download.geoservice.dlr.de/WSF3D/files/global/WSF3D_V02_BuildingHeight.tif", timeout=20)
print("WSF3D_V02_BuildingHeight.tif HEAD:", rh.status_code, rh.headers.get("Content-Length"), rh.headers.get("Accept-Ranges"))
rt = s.get("https://download.geoservice.dlr.de/WSF3D/files/tiles/", timeout=20)
tiles = [x for x in re.findall(r'href="([^"]+)"', rt.text) if not x.startswith("?") and not x.startswith("http") and x != "../"]
print("WSF3D tiles matching e099|e100|e101|n13|n14:", [t for t in tiles if any(k in t for k in ["e099", "e100", "e101", "n13", "n14"])])
