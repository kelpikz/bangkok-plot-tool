"""Probe official URLs, sizes, licences, and release versions for candidate datasets."""

import re
import requests

URLS = [
    ("JRC GHSL root", "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/"),
    ("JRC OBAT R2024A", "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/"),
    ("Copernicus OBAT R2024A page", "https://human-settlement.emergency.copernicus.eu/ghs_obatR2024a.php"),
    ("Copernicus datasets page", "https://human-settlement.emergency.copernicus.eu/datasets.php"),
    ("Google Open Buildings 2.5D EE catalog", "https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings-temporal_v1"),
    ("Google Open Buildings 2.5D GCS bucket root", "https://storage.googleapis.com/open-buildings-temporal-data/?max-keys=20"),
    ("Google Open Buildings 2.5D GCS v1", "https://storage.googleapis.com/open-buildings-temporal-data/?prefix=v1/&delimiter=/&max-keys=50"),
    ("Microsoft Global ML README", "https://raw.githubusercontent.com/microsoft/GlobalMLBuildingFootprints/main/README.md"),
    ("GlobalBuildingAtlas GitHub", "https://raw.githubusercontent.com/zhu-xlab/GlobalBuildingAtlas/main/README.md"),
    ("GlobalBuildingAtlas HF API", "https://huggingface.co/api/datasets/zhu-xlab/GlobalBuildingAtlas"),
    ("GlobalBuildingAtlas ODbL HF API", "https://huggingface.co/api/datasets/zhu-xlab/GBA.ODbLPolygon"),
    ("GlobalBuildingAtlas LoD1 HF API", "https://huggingface.co/api/datasets/zhu-xlab/GBA.LoD1"),
    ("WSF3D DLR geoservice", "https://geoservice.dlr.de/eoc/ogc/wcs?SERVICE=WCS&REQUEST=GetCapabilities"),
]

session = requests.Session()
session.headers["User-Agent"] = "bangkok-building-heights-probe/1.0"

for label, url in URLS:
    print(f"\n=== {label} ===")
    print(f"URL: {url}")
    try:
        r = session.get(url, timeout=25, allow_redirects=True)
        print(f"Status: {r.status_code} | Final URL: {r.url} | Len: {len(r.content)}")
        text = r.text
        if "OBAT" in label or "GHSL" in label or "Copernicus" in label:
            matches = sorted(set(re.findall(r'[A-Za-z0-9_.-]*(?:OBAT|BUILT_H|2024|2025|2026|THA)[A-Za-z0-9_.-]*', text)))
            print("Matches:", matches[:60])
        elif "GCS" in label:
            print(text[:1500])
        elif "HF API" in label:
            print(text[:1500])
        else:
            print(text[:1200])
    except Exception as exc:
        print(f"ERROR: {type(exc).__name__}: {exc}")
