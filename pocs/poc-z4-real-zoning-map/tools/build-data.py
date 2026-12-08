"""Package Z2 data for file://. Display and exact lookup load independently."""

import argparse
import base64
import gzip
import json
import math
import os
import subprocess
import uuid
from collections import defaultdict
from pathlib import Path

from shapely import make_valid
from shapely.geometry import MultiPolygon, mapping, shape

POC = Path(__file__).resolve().parents[1]
SOURCE = POC.parent / "poc-z2-bma-zoning-data" / "data"
RENDERERS = POC.parent / "zoning-probe" / "official"
DATA = POC / "data"
PLANS = {"2556": "lu2013", "2568-draft": "draft90_landuse"}
THAI_DIGITS = str.maketrans("๐๑๒๓๔๕๖๗๘๙", "0123456789")
CELL = 0.025


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def encode(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def collection(features):
    return {"type": "FeatureCollection", "features": features}


def bundle(key, value):
    compressed = gzip.compress(encode(value), compresslevel=9, mtime=0)
    encoded = base64.b64encode(compressed).decode("ascii")
    path = DATA / f"{key}.js"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f'window.receiveBangkokData("{key}","{encoded}");\n', encoding="ascii", newline="\n")
    return {"gzipBytes": len(compressed), "fileBytes": path.stat().st_size}


def rings(geometry):
    if geometry["type"] == "Polygon":
        yield from geometry["coordinates"]
    else:
        for polygon in geometry["coordinates"]:
            yield from polygon


def bounds(feature):
    x, y = zip(*(xy[:2] for ring in rings(feature["geometry"]) for xy in ring))
    return [min(x), min(y), max(x), max(y)]


def simplify(features, executable):
    temp = POC / f".display-{uuid.uuid4().hex}"
    temp.mkdir()
    src, dest = temp / "source.geojson", temp / "display.geojson"
    try:
        src.write_bytes(encode(collection(features)))
        subprocess.run([
            "node", str(executable), str(src), "-simplify", "dp", "interval=2m", "keep-shapes",
            "-o", "format=geojson", "precision=0.000001", str(dest),
        ], check=True)
        result = read(dest)
    finally:
        src.unlink(missing_ok=True)
        dest.unlink(missing_ok=True)
        temp.rmdir()
    original = {feature["properties"]["fid"]: feature for feature in features}
    repaired = 0
    for feature in result["features"]:
        fid = feature["properties"]["fid"]
        if not feature.get("geometry"):
            feature["geometry"] = original[fid]["geometry"]
        polygon = shape(feature["geometry"])
        if not polygon.is_valid:
            fixed = make_valid(polygon)
            if fixed.geom_type == "GeometryCollection":
                parts = [part for part in fixed.geoms if part.geom_type == "Polygon"]
                fixed = MultiPolygon(parts)
            geometry = mapping(fixed) if fixed.area and fixed.is_valid else original[fid]["geometry"]
            feature["geometry"] = geometry
            repaired += 1
        feature["id"] = fid
    assert len(result["features"]) == len(original)
    return result, repaired


def lookup_files(plan, features):
    cells = defaultdict(list)
    for feature in features:
        box = bounds(feature)
        x = math.floor((box[0] + box[2]) / 2 / CELL)
        y = math.floor((box[1] + box[3]) / 2 / CELL)
        cells[x, y].append((box, feature))

    index = []
    total_bytes = 0
    max_bytes = 0
    for (x, y), entries in sorted(cells.items()):
        pack = []
        length = 0
        position = 0
        for box, feature in sorted(entries, key=lambda entry: entry[0][:2]):
            size = len(encode(feature))
            if pack and length + size > 360_000:
                key = f"lookup/{plan}/{x}-{y}-{position}"
                n = bundle(key, collection(pack))["fileBytes"]
                total_bytes += n
                max_bytes = max(max_bytes, n)
                pack, length, position = [], 0, position + 1
            key = f"lookup/{plan}/{x}-{y}-{position}"
            index.append([*box, key])
            pack.append(feature)
            length += size
        n = bundle(key, collection(pack))["fileBytes"]
        total_bytes += n
        max_bytes = max(max_bytes, n)
    return {
        "index": bundle(f"lookup-{plan}", index),
        "shards": len({entry[4] for entry in index}),
        "shardBytes": total_bytes,
        "maxShardBytes": max_bytes,
    }


def overlays(plan):
    if plan == "2556":
        files = {
            "openAreas": "open-space-areas", "planting": "open-space-lines",
            "roads": "planned-roads-areas", "roadLines": "planned-roads-lines",
        }
    else:
        files = {
            "openAreas": "open-space-parks",
            "waterfront": "open-space-waterfront", "roads": "planned-roads-areas",
        }
    return {key: read(SOURCE / f"{name}-{plan}.geojson") for key, name in files.items()}


def color_rules(rules, snapshot):
    colors = {}
    if snapshot.exists():
        with gzip.open(snapshot, "rt", encoding="utf-8") as raw:
            colors = {row["properties"]["OBJECTID"]: row["properties"]["LUP_COLOUR"] for row in json.load(raw)["features"]}
    for plan, renderer_name in PLANS.items():
        renderer = read(RENDERERS / f"layerinfo_{renderer_name}.json")["drawingInfo"]["renderer"]
        palette = {}
        for row in renderer["uniqueValueInfos"]:
            zone = row["value"].translate(THAI_DIGITS)
            color = "#" + "".join(f"{channel:02x}" for channel in row["symbol"]["color"][:3])
            palette[zone] = {"color": color}
            if row["symbol"]["style"] == "esriSFSBackwardDiagonal":
                palette[zone].update(color="#ffffff", hatched=True)
        if plan == "2556":
            palette.update({"อ.3": {"color": "#f4a641"}, "ขาว": {"color": "#ffffff"},
                            "ทหาร": {"color": "#0070ff"}})
            for zone, entry in palette.items():
                rules.setdefault(zone, {}).update(entry)
        else:
            rules[plan] = palette
    return colors


def build_plan(plan, executable, rules, official_colors):
    raw = read(SOURCE / f"zones-{plan}.geojson")
    palette = rules if plan == "2556" else rules[plan]
    metadata = {"source": raw["features"][0]["properties"]["source_url"], "recordCount": len(raw["features"])}
    exact = []
    display = []
    for feature in raw["features"]:
        if not feature.get("geometry"):
            continue
        props = {key: value for key, value in feature["properties"].items() if key not in ("source_url", "fetched_at", "plan")}
        style = palette.get(props["zone"], {})
        props.update(fillColor=style.get("color", "#ffffff"), hatched=bool(style.get("hatched")))
        if plan == "2556" and feature["id"] in official_colors:
            props["LUP_COLOUR"] = official_colors[feature["id"]]
        exact.append({**feature, "properties": props})
        display_props = {key: props[key] for key in ("zone", "fillColor", "hatched")}
        display.append({**feature, "properties": dict(display_props, fid=feature["id"])})
    generalized, repaired = simplify(display, executable)
    raw_vertices = sum(len(ring) for feature in exact for ring in rings(feature["geometry"]))
    display_vertices = sum(len(ring) for feature in generalized["features"] for ring in rings(feature["geometry"]))
    return {
        **metadata,
        "featureCount": len(exact),
        "rawVertices": raw_vertices,
        "displayVertices": display_vertices,
        "repairedDisplayFeatures": repaired,
        "display": bundle(f"zones-{plan}", generalized),
        "overlays": bundle(f"overlays-{plan}", overlays(plan)),
        "lookup": lookup_files(plan, exact),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mapshaper", type=Path, required=True, help="Path to mapshaper@0.8.21/bin/mapshaper")
    parser.add_argument("--snapshots", type=Path, default=Path(os.environ["TEMP"]) / "bma-zoning-snapshots")
    args = parser.parse_args()
    rules = read(POC.parent / "poc-z1-zoning-overlay" / "data" / "zone-rules.json")
    colors = color_rules(rules, args.snapshots / "zones-2556.json.gz")
    (DATA / "zone-rules.json").write_text(json.dumps(rules, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    plans = {plan: build_plan(plan, args.mapshaper, rules, colors) for plan in PLANS}
    plans["2568-draft"]["roadside"] = bundle("roadside-2568-draft", read(SOURCE / "open-space-roadside-2568-draft.geojson"))
    (DATA / "plans.js").write_bytes(b"window.BANGKOK_PLANS=" + encode(plans) + b";\n")
    print(json.dumps(plans, indent=2))


if __name__ == "__main__":
    main()
