"""Download lightweight catalogs/manifests and inspect exact tile URLs and sizes for Bangkok."""

import csv
import io
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
import requests

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

OUT_DIR = Path(r"E:\Projects\generalistMachines\pocs\building-heights\data\_catalogs")
OUT_DIR.mkdir(parents=True, exist_ok=True)

s = requests.Session()
s.headers["User-Agent"] = "bangkok-building-heights-probe/1.0"

print("=== 1. JRC Data Catalogue API for GHS-OBAT ===")
try:
    r = s.get("https://data.jrc.ec.europa.eu/api/3/action/package_show?id=f41a22f1-5741-4c41-86eb-6384654f6927", timeout=30)
    print("JRC CKAN status:", r.status_code)
    if r.status_code == 200:
        d = r.json()["result"]
        print("Title:", d.get("title"))
        print("License:", d.get("license_title"), d.get("license_url"))
        for res in d.get("resources", []):
            print("  Resource:", res.get("name"), "|", res.get("format"), "|", res.get("url"))
except Exception as e:
    print("JRC CKAN ERR:", e)

print("\n=== 1b. JRC jeodpp OBAT directory check (timeout=60) ===")
for sub in [
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_GPKG_GLOBE_R2024A/",
    "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_CSV_GLOBE_R2024A/",
]:
    try:
        r = s.get(sub, timeout=60)
        print(sub, "->", r.status_code, len(r.text))
        links = re.findall(r'href="([^"]*THA[^"]*|[^"]*GPKG[^"]*|[^"]*CSV[^"]*)"', r.text, re.I)
        print("  Links:", links[:20])
        if not links:
            all_hrefs = re.findall(r'href="([^"]+)"', r.text)
            print("  Sample hrefs:", all_hrefs[:20])
    except Exception as e:
        print(sub, "ERR:", e)

print("\n=== 2. Google Open Buildings 2.5D manifests list ===")
try:
    manifests = []
    marker = ""
    while True:
        url = "https://storage.googleapis.com/open-buildings-temporal-data/?prefix=v1/manifests/&max-keys=1000"
        if marker:
            url += f"&marker={marker}"
        r = s.get(url, timeout=30)
        root = ET.fromstring(r.text)
        ns = {"s3": "http://doc.s3.amazonaws.com/2006-03-01"}
        keys = [el.text for el in root.findall(".//s3:Contents/s3:Key", ns)]
        manifests.extend(keys)
        trunc = root.find("s3:IsTruncated", ns)
        if trunc is not None and trunc.text == "true":
            nm = root.find("s3:NextMarker", ns)
            marker = nm.text if nm is not None else keys[-1]
        else:
            break
    print(f"Total manifest files: {len(manifests)}")
    utm47n = [k for k in manifests if "32647" in k]
    print("EPSG:32647 manifests:", utm47n)
    # Check also 2023 manifests count
    m2023 = [k for k in manifests if "2023_06_30" in k]
    print("2023_06_30 manifests count:", len(m2023), "sample:", m2023[:10])
except Exception as e:
    print("GCS manifests ERR:", e)

print("\n=== 3. Microsoft Global ML dataset-links.csv (2026-11-12) ===")
try:
    ms_url = "https://bfppub.blob.core.windows.net/%24web/2026-11-12/dataset-links.csv"
    r = s.get(ms_url, timeout=60)
    print("MS CSV status:", r.status_code, "bytes:", len(r.content))
    (OUT_DIR / "ms_dataset_links.csv").write_bytes(r.content)
    reader = csv.DictReader(io.StringIO(r.text))
    print("MS columns:", reader.fieldnames)
    th_rows = [row for row in reader if row.get("Location") == "Thailand"]
    print("Thailand rows:", len(th_rows))
    for row in th_rows[:5]:
        print(" ", row)
    # Also check building-height-coverage.geojson if small
    rh = s.head("https://minedbuildings.z5.web.core.windows.net/global-buildings/buildings-with-height-coverage.geojson", timeout=20, allow_redirects=True)
    print("MS height coverage geojson HEAD:", rh.status_code, rh.headers.get("Content-Length"))
except Exception as e:
    print("MS ERR:", e)

print("\n=== 4. GlobalBuildingAtlas HuggingFace Asia files (e100_n15) ===")
for repo in ["zhu-xlab/GBA.ODbLPolygon", "zhu-xlab/GBA.LoD1"]:
    try:
        r = s.get(f"https://huggingface.co/api/datasets/{repo}", timeout=30)
        d = r.json()
        siblings = [x["rfilename"] for x in d.get("siblings", [])]
        bkk = [x for x in siblings if "e100_n15" in x or "e100_n20" in x or "representative" in x or "readme" in x.lower() or ".geojson" in x and "asia" not in x]
        print(f"{repo} (license={d.get('cardData', {}).get('license')}): total files={len(siblings)}")
        print("  matching e100_n15/meta:", bkk[:25])
    except Exception as e:
        print(repo, "ERR:", e)

print("\n=== 5. 3D-GloBFP readme & data_links ===")
try:
    for fname in ["readme.txt", "data_links.txt"]:
        r = s.get(f"https://zenodo.org/api/records/15487006/files/{fname}/content", timeout=30)
        print(f"--- {fname} ({r.status_code}) ---")
        print(r.text[:2500])
except Exception as e:
    print("3D-GloBFP ERR:", e)

print("\n=== 6. WSF3D /WSF3D/files/ listing ===")
try:
    r = s.get("https://download.geoservice.dlr.de/WSF3D/files/", timeout=30)
    rows = re.findall(r'<a href="([^"]+)"[^>]*>([^<]+)</a>', r.text)
    for href, text in rows:
        if not href.startswith("?"):
            print("  WSF3D:", href, "|", text)
except Exception as e:
    print("WSF3D ERR:", e)
