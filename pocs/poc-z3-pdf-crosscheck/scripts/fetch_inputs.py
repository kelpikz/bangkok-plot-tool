"""Download the 90-day draft BMA land-use PDF and vector polygons (EPSG:32647).

Run: python -I fetch_inputs.py
"""
from __future__ import annotations

import json
import pathlib
import sys
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

PDF_ID = "1ZlhSwsH3tJOm3q05ID6xnse64AXE7f_3"
PDF_URL = f"https://drive.google.com/uc?export=download&id={PDF_ID}"
PDF_PATH = DATA_DIR / "draft90_landuse.pdf"

SERVICE_BASE = (
    "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/"
    "Plan4BKK/"
    + urllib.parse.quote("ร่างผังเมืองรวมกรุงเทพมหานคร_ปิดประกาศ90วัน_20260818")
    + "/MapServer/7"
)
GEOJSON_PATH = DATA_DIR / "draft90_landuse_32647.geojson"
META_PATH = DATA_DIR / "layer7_meta.json"

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"


def http_get(url: str, timeout: int = 120) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def ensure_pdf() -> None:
    if PDF_PATH.exists() and PDF_PATH.stat().st_size > 1_000_000:
        with PDF_PATH.open("rb") as f:
            head = f.read(5)
        if head == b"%PDF-":
            print(f"Reusing existing PDF: {PDF_PATH} ({PDF_PATH.stat().st_size} bytes)")
            return
    print(f"Downloading PDF from {PDF_URL} ...")
    data = http_get(PDF_URL, timeout=180)
    if not data.startswith(b"%PDF-"):
        raise RuntimeError(
            f"Expected %PDF- header, got {data[:120]!r} (length {len(data)})"
        )
    PDF_PATH.write_bytes(data)
    print(f"Saved PDF: {PDF_PATH} ({len(data)} bytes)")


def ensure_vectors() -> None:
    if GEOJSON_PATH.exists() and GEOJSON_PATH.stat().st_size > 1_000_000:
        obj = json.loads(GEOJSON_PATH.read_text(encoding="utf-8"))
        feats = obj.get("features", [])
        if feats:
            print(f"Reusing existing GeoJSON: {GEOJSON_PATH} ({len(feats)} features)")
            return

    meta_raw = http_get(f"{SERVICE_BASE}?f=json", timeout=60)
    META_PATH.write_bytes(meta_raw)

    ids_raw = http_get(
        f"{SERVICE_BASE}/query?where=1%3D1&returnIdsOnly=true&f=json",
        timeout=60,
    )
    ids_info = json.loads(ids_raw.decode("utf-8"))
    fids = sorted(ids_info["objectIds"])
    print(f"Total FIDs reported by service: {len(fids)} (min={fids[0]}, max={fids[-1]})")

    step = 1000
    all_features: list[dict] = []
    seen_fids: set[int] = set()
    lo = fids[0]
    hi_max = fids[-1] + 1
    while lo < hi_max:
        hi = lo + step
        where = urllib.parse.quote(f"FID>={lo} AND FID<{hi}")
        url = (
            f"{SERVICE_BASE}/query?where={where}"
            f"&outFields=*&outSR=32647&f=geojson"
        )
        print(f"Fetching FID>={lo} AND FID<{hi} ...")
        page_raw = http_get(url, timeout=120)
        page = json.loads(page_raw.decode("utf-8"))
        if "error" in page:
            raise RuntimeError(f"ArcGIS error for {where}: {page['error']}")
        if page.get("exceededTransferLimit"):
            raise RuntimeError(f"Transfer limit exceeded for {where}; decrease step")
        feats = page.get("features", [])
        for feat in feats:
            fid = feat.get("properties", {}).get("FID", feat.get("id"))
            if fid in seen_fids:
                continue
            seen_fids.add(fid)
            all_features.append(feat)
        print(f"  got {len(feats)} features (total={len(all_features)})")
        lo = hi

    if len(seen_fids) != len(fids):
        missing = sorted(set(fids) - seen_fids)
        raise RuntimeError(
            f"Missing {len(missing)} FIDs (first 10: {missing[:10]})"
        )

    out = {
        "type": "FeatureCollection",
        "crs": {"type": "name", "properties": {"name": "EPSG:32647"}},
        "features": all_features,
    }
    GEOJSON_PATH.write_text(
        json.dumps(out, ensure_ascii=False), encoding="utf-8"
    )
    print(f"Saved GeoJSON: {GEOJSON_PATH} ({len(all_features)} features)")


def main() -> int:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    ensure_pdf()
    ensure_vectors()
    return 0


if __name__ == "__main__":
    sys.exit(main())
