"""Fetch public BMA ArcGIS layers. Run with python -I."""

import argparse
from datetime import datetime, timezone
import gzip
import json
from pathlib import Path
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
PROBE = ROOT.parent / "zoning-probe" / "official"
BASE = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services"
ORIGINAL = "GI_Platform/BMAGI_Planing/MapServer"
COPY = "GI_Platform/BMAGI_Planing_2024/MapServer"
DRAFT = "Plan4BKK/ร่างผังเมืองรวมกรุงเทพมหานคร_ปิดประกาศ90วัน_20260818/MapServer"
DEFAULT_CACHE = Path(tempfile.gettempdir()) / "bma-zoning-snapshots"
USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"
MAX_RESPONSE = 24 * 1024 * 1024
PAGE_SIZE = 350
ROAD_BOX = "13.43,100.22,14.05,101.02"
OVERPASS = (
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
)

# Match the planning layers by their subject, not by the ArcGIS layer number.
PAIRS = (
    ("zones", 1, 1, "lu2013", 607),
    ("planned-roads-lines", 4, 3, "2013_transport_line", 136),
    ("planned-roads-areas", 5, 4, "2013_transport_area", 136),
    ("open-space-areas", 7, 10, "2013_openspace_area", 129),
    ("open-space-lines", 8, 11, "2013_openspace_line", 79),
    ("treatment-plants", 10, 6, None, None),
    ("drainage-projects", 11, 7, None, None),
    ("treatment-areas", 12, 8, None, None),
)
DRAFT_LAYERS = (
    ("zones", 7, "draft90_landuse", 4653),
    ("open-space-parks", 13, "draft90_openspace_ln", 365),
    ("open-space-roadside", 14, None, 101),
    ("open-space-waterfront", 15, None, 47),
    ("planned-roads-areas", 24, "draft90_roads_width", 96),
    ("plan-boundary", 1, None, None),
)


def request_json(url, **params):
    request = Request(f"{url}?{urlencode(params)}", headers={"User-Agent": USER_AGENT})
    for attempt in range(4):
        time.sleep(0.45 if attempt == 0 else 2 ** attempt)
        try:
            with urlopen(request, timeout=60) as response:
                body = response.read(MAX_RESPONSE + 1)
            if len(body) > MAX_RESPONSE:
                raise ValueError(f"Response exceeded {MAX_RESPONSE} bytes: {url}")
            payload = json.loads(body)
            if "error" in payload:
                raise ValueError(f"ArcGIS returned {payload['error']!r} at {url}")
            return payload
        except (HTTPError, URLError, OSError, ValueError) as error:
            if isinstance(error, HTTPError) and error.code not in {408, 429, 500, 502, 503, 504}:
                raise
            if attempt == 3:
                raise
            print(f"Retry {attempt + 1}: {url} ({error})", flush=True)


def fetch_layer(cache, name, service, layer, probe_name, expected, refresh):
    url = f"{BASE}/{quote(service, safe='/')}/{layer}"
    target = cache / f"{name}.json.gz"
    if target.exists() and not refresh:
        print(f"{name}: cached", flush=True)
        return

    schema_path = PROBE / f"layerinfo_{probe_name}.json"
    metadata = (
        json.loads(schema_path.read_bytes())
        if probe_name and schema_path.exists() and not refresh
        else request_json(url, f="json")
    )
    ids = request_json(f"{url}/query", f="json", where="1=1", returnIdsOnly="true")
    oid = ids["objectIdFieldName"]
    if oid not in {field["name"] for field in metadata["fields"] if field["type"] == "esriFieldTypeOID"}:
        raise ValueError(f"Unexpected object ID field {oid!r} at {url}")
    expected_ids = sorted(ids["objectIds"] or [])
    if len(expected_ids) != len(set(expected_ids)):
        raise ValueError(f"Duplicate IDs in the source ID list: {url}")
    if expected is not None and len(expected_ids) != expected:
        print(f"{name}: source count changed from {expected} to {len(expected_ids)}", flush=True)

    features = []
    page_size = min(PAGE_SIZE, metadata.get("maxRecordCount") or PAGE_SIZE)
    for start in range(0, len(expected_ids), page_size):
        page = expected_ids[start:start + page_size]
        result = request_json(
            f"{url}/query", f="geojson", outSR=4326, outFields="*",
            where=f"{oid}>={page[0]} AND {oid}<{page[-1] + 1}",
        )
        if result.get("type") != "FeatureCollection" or result.get("exceededTransferLimit"):
            raise ValueError(f"Unexpected or truncated feature page: {url}, {page[0]}")
        found = sorted(result["features"], key=lambda feature: feature["properties"][oid])
        if [feature["properties"][oid] for feature in found] != page:
            raise ValueError(f"Source IDs changed during download: {url}, {page[0]}")
        features.extend(found)

    snapshot = {
        "type": "FeatureCollection", "features": features, "source_url": url,
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "id_field": oid, "fields": metadata["fields"],
    }
    temporary = target.with_suffix(".tmp")
    with gzip.open(temporary, "wt", encoding="utf-8") as output:
        json.dump(snapshot, output, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    temporary.replace(target)
    print(f"{name}: {len(features)} features", flush=True)


def fetch_comparison_geometry(cache, refresh):
    missing = []
    for name, original, copy, _, _ in PAIRS:
        with gzip.open(cache / f"{name}-2556-copy.json.gz", "rt", encoding="utf-8") as source:
            snapshot = json.load(source)
        if any(feature["geometry"] is None for feature in snapshot["features"]):
            missing.append((name, original, copy))
    if not missing:
        return

    # Identify exposes the map geometry for layers where Query returns null.
    # Use the same native CRS and parameters on both services.
    extent = "640000,1487000,713000,1548000"
    boxes = [
        f"{west},{south},{east},{north}"
        for west, east in ((640000, 676500), (676500, 713000))
        for south, north in ((1487000, 1517500), (1517500, 1548000))
    ]
    for service, suffix, column in ((ORIGINAL, "", 1), (COPY, "-copy", 2)):
        target = cache / f"identify-2556{suffix}.json.gz"
        if target.exists() and not refresh:
            continue
        layers = {pair[column]: pair[0] for pair in missing}
        ids = ",".join(str(layer) for layer in layers)
        found = {name: {} for name in layers.values()}
        for box in boxes:
            payload = request_json(
                f"{BASE}/{service}/identify", f="json", geometry=box, geometryType="esriGeometryEnvelope",
                sr=32647, layers=f"all:{ids}", mapExtent=extent, imageDisplay="1500,1250,96",
                tolerance=0, returnGeometry="true", returnFieldName="true", maxAllowableOffset=0,
            )
            for result in payload["results"]:
                geometry = result["geometry"]
                if geometry["spatialReference"].get("latestWkid", geometry["spatialReference"]["wkid"]) != 32647:
                    raise ValueError(f"Unexpected identify CRS: {geometry['spatialReference']}")
                name = layers[result["layerId"]]
                oid = str(result["attributes"]["OBJECTID"])
                found[name][oid] = geometry
        for name, rows in found.items():
            with gzip.open(cache / f"{name}-2556{suffix}.json.gz", "rt", encoding="utf-8") as source:
                snapshot = json.load(source)
            expected = {str(feature["properties"][snapshot["id_field"]]) for feature in snapshot["features"]}
            if rows.keys() != expected:
                raise ValueError(f"Incomplete identify response for {service}/{name}: {len(rows)} of {len(expected)} IDs")
        temporary = target.with_suffix(".tmp")
        with gzip.open(temporary, "wt", encoding="utf-8") as output:
            json.dump(found, output, separators=(",", ":"), allow_nan=False)
        temporary.replace(target)
        print(f"{service} identify: {sum(map(len, found.values()))} features", flush=True)


def fetch_roads(cache, refresh):
    target = cache / "osm-primary-trunk.json.gz"
    if target.exists() and not refresh:
        return
    highway = '["highway"~"^(primary|trunk)$"]'
    english = '["name:en"~"^(Rama (IV|4|III|3)|Sukhumvit|Ratchadaphisek|Charoen Krung)( Road)?$",i]'
    thai = '["name"~"^ถนน(พระรามที่ [๓๔34]|สุขุมวิท|รัชดาภิเษก|เจริญกรุง)$"]'
    query = f"[out:json][timeout:30];(way{highway}{english}({ROAD_BOX});way{highway}{thai}({ROAD_BOX}););out geom;"
    for endpoint in OVERPASS:
        try:
            payload = request_json(endpoint, data=query)
            if payload.get("remark") or not payload.get("elements"):
                raise ValueError(f"Overpass returned an incomplete response: {payload.get('remark')}")
            break
        except (OSError, ValueError) as error:
            print(f"{endpoint}: {error}", flush=True)
    else:
        raise RuntimeError("All Overpass mirrors failed")
    payload["source_url"] = endpoint
    temporary = target.with_suffix(".tmp")
    with gzip.open(temporary, "wt", encoding="utf-8") as output:
        json.dump(payload, output, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    temporary.replace(target)
    print(f"OSM primary and trunk roads: {len(payload['elements'])} ways", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--refresh", action="store_true")
    args = parser.parse_args()
    args.cache_dir.mkdir(parents=True, exist_ok=True)
    for name, original, copy, probe_name, count in PAIRS:
        fetch_layer(args.cache_dir, f"{name}-2556", ORIGINAL, original, probe_name, count, args.refresh)
        fetch_layer(args.cache_dir, f"{name}-2556-copy", COPY, copy, None, None, args.refresh)
    for name, layer, probe_name, count in DRAFT_LAYERS:
        fetch_layer(args.cache_dir, f"{name}-2568-draft", DRAFT, layer, probe_name, count, args.refresh)
    fetch_comparison_geometry(args.cache_dir, args.refresh)
    fetch_layer(args.cache_dir, "admin-area-bma", "EXTERNAL/Basemap_2564_Public/MapServer", 19, None, 180, args.refresh)
    fetch_roads(args.cache_dir, args.refresh)


if __name__ == "__main__":
    main()
