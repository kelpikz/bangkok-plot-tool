"""Export station/platform points and geometry from the saved Overpass replies."""

import argparse
import collections
import json
import math
import re
from pathlib import Path

from pyproj import Transformer
from shapely import make_valid, transform, union_all
from shapely.geometry import LineString, Point, Polygon, mapping, shape

from importlib import import_module

pack = import_module("build-data")
SOURCE = "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
LICENSE = "https://www.openstreetmap.org/copyright"
PROJECT = Transformer.from_crs(4326, 32647, always_xy=True).transform
UNPROJECT = Transformer.from_crs(32647, 4326, always_xy=True).transform
LINES = {
    "BTS Sukhumvit": "#438113", "BTS Silom": "#25765e", "BTS Gold": "#a67c23",
    "MRT Blue": "#205bb6", "MRT Purple": "#7948a1", "MRT Yellow": "#b88202", "MRT Pink": "#c44783",
    "Airport Rail Link": "#76212d", "SRT Dark Red": "#bf282e", "SRT Light Red": "#ee6261",
}
REFS = {
    r"[NE]\d+|CEN": "BTS Sukhumvit", r"[SW]\d+|CEN": "BTS Silom", r"G\d+": "BTS Gold",
    r"BL\d+": "MRT Blue", r"PP\d+": "MRT Purple", r"YL\d+": "MRT Yellow", r"PK\d+|MT\d+": "MRT Pink",
    r"A\d+": "Airport Rail Link", r"RN\d+": "SRT Dark Red", r"RW\d+": "SRT Light Red",
}
RED_TERMINAL = 8986366369


def geom(element):
    if element["type"] == "node":
        return Point(element["lon"], element["lat"])
    coords = [(p["lon"], p["lat"]) for p in element.get("geometry", []) if p]
    if len(coords) >= 4 and coords[0] == coords[-1]:
        return make_valid(Polygon(coords))
    if len(coords) >= 2:
        return LineString(coords)
    return None


def object_key(element):
    return f'{element["type"]}/{element["id"]}'


def names(element):
    return {name.casefold() for key, name in element["tags"].items() if key in ("name", "name:en", "name:th")}


def ref_lines(tags):
    refs = tags.get("ref", "").split(";")
    return {line for expr, line in REFS.items() if any(re.fullmatch(expr, ref) for ref in refs)}


def route_line(route):
    tags = route.get("tags", {})
    label = tags.get("name:en", tags.get("name", ""))
    return next((line for line in LINES if line in label), None)


def feature(geometry, **properties):
    return {"type": "Feature", "geometry": mapping(geometry), "properties": properties}


def mode(line):
    if line.startswith(("SRT ", "Airport Rail Link")):
        return "train"
    if line in ("MRT Pink", "MRT Yellow", "BTS Gold"):
        return "monorail"
    return "subway"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("overpass", type=Path)
    parser.add_argument("stop_nodes", type=Path)
    args = parser.parse_args()
    snapshot = pack.read(args.overpass)
    elements = snapshot["elements"]
    stop_nodes = {e["id"]: e for e in pack.read(args.stop_nodes)["elements"]}
    boundary = union_all([make_valid(shape(row["geometry"])) for row in pack.read(
        pack.POC.parent / "zoning-probe/layers/data/bma_admin_area.geojson")["features"]])
    stations = {}
    all_stations = {}
    route_platforms = collections.defaultdict(set)
    notes = []

    for element in elements:
        tags = element.get("tags", {})
        if tags.get("railway") != "station" or not names(element):
            continue
        point = geom(element)
        if point is None:
            continue
        lines = ref_lines(tags)
        if element["id"] == RED_TERMINAL:
            lines = {"SRT Dark Red", "SRT Light Red"}
        elif not lines and tags.get("station") in ("subway", "light_rail", "monorail"):
            notes.append(object_key(element))
        key = object_key(element)
        row = {"key": key, "p": point.centroid, "m": transform(point.centroid, PROJECT, interleaved=False),
               "lines": lines, "name": tags.get("name:en", tags.get("name")), "names": names(element),
               "ref": tags.get("ref"), "kind": "station", "stops": collections.defaultdict(list)}
        all_stations[key] = row
        if lines:
            stations[key] = row

    for route in elements:
        line = route_line(route)
        if not line or not route.get("members"):
            continue
        for member in route["members"]:
            if member["role"].startswith("platform"):
                route_platforms[f'{member["type"]}/{member["ref"]}'].add(line)
            if member["role"] not in ("stop", "stop_entry_only", "stop_exit_only") or member["ref"] not in stop_nodes:
                continue
            stop = stop_nodes[member["ref"]]
            point = geom(stop)
            metric = transform(point, PROJECT, interleaved=False)
            matching = [row for row in all_stations.values()
                        if line in row["lines"] and (not names(stop) or names(stop) & row["names"])]
            nearest = min(matching, key=lambda row: row["m"].distance(metric), default=None)
            if nearest and nearest["m"].distance(metric) <= 450:
                nearest["stops"][line].append(metric)
                continue
            if not boundary.covers(point) or not names(stop):
                continue
            key = object_key(stop)
            name = stop["tags"].get("name:en", stop["tags"].get("name"))
            existing = next((row for row in stations.values() if row["kind"] == "stop position"
                             and line in row["lines"] and name == row["name"] and row["m"].distance(metric) < 450), None)
            if existing:
                existing["stops"][line].append(metric)
                continue
            stations[key] = {"key": key, "p": point, "m": metric, "lines": {line}, "name": name,
                             "names": names(stop), "ref": None, "kind": "stop position",
                             "stops": {line: [metric]}}

    platforms = collections.defaultdict(list)
    missing_platforms = []
    for element in elements:
        tags = element.get("tags", {})
        if tags.get("railway") != "platform" and tags.get("public_transport") != "platform":
            continue
        key = object_key(element)
        geometry = geom(element)
        if geometry is None:
            missing_platforms.append(key)
            continue
        if geometry.geom_type == "GeometryCollection":
            geometry = max(geometry.geoms, key=lambda part: (part.area, part.length))
        if tags.get("tram") == "yes" or tags.get("bus") == "yes":
            continue
        metric = transform(geometry, PROJECT, interleaved=False)
        tagged_modes = {value for value in ("monorail", "subway", "train") if tags.get(value) == "yes"}
        if tags.get("light_rail") == "yes":
            tagged_modes.add("subway")
        # Untagged platforms still need a nearby matching rail station.
        candidates = []
        for row in stations.values():
            for line in row["lines"]:
                if key in route_platforms and line not in route_platforms[key]:
                    continue
                if tagged_modes and mode(line) not in tagged_modes:
                    continue
                if tags.get("network") == "BTS" and not line.startswith("BTS "):
                    continue
                if tags.get("network") == "MRT" and not line.startswith("MRT "):
                    continue
                center_distance = row["m"].distance(metric)
                if center_distance > 230:
                    continue
                stop_distance = min((point.distance(metric) for point in row["stops"].get(line, [])), default=math.inf)
                score = min(stop_distance + 12, center_distance + 25)
                if key in route_platforms or score <= 125:
                    candidates.append((score, center_distance, line, row))
        if not candidates:
            continue
        score, center_distance, line, row = min(candidates, key=lambda candidate: candidate[:3])
        if mode(line) == "train" and key not in route_platforms and score > 40:
            continue
        platforms[row["key"]].append((key, geometry, metric, line))

    points, buffers, counts, covered = [], [], collections.Counter(), collections.Counter()
    for key, row in stations.items():
        lines = sorted(row["lines"], key=list(LINES).index)
        props = dict(name=row["name"], lines=lines, color=LINES[lines[0]], stationId=key, source=SOURCE)
        points.append(feature(row["p"], **props, kind=row["kind"], osm=key, ref=row["ref"]))
        counts.update(lines)
        assigned = platforms[key]
        if assigned:
            covered.update({line for _, _, _, line in assigned})
        for platform_key, geographic, metric, line in assigned:
            points.append(feature(geographic.centroid, **{**props, "lines": [line], "color": LINES[line]},
                                  kind="platform", osm=platform_key, footprint=mapping(geographic)))
        for line in lines:
            footprints = [metric for _, _, metric, assigned_line in assigned if assigned_line == line]
            if not footprints:
                footprints = [row["m"]]
            buffers.extend(item.buffer(500, quad_segs=12) for item in footprints)

    output = {
        **pack.collection(points),
        "source": {"name": "OpenStreetMap via Overpass", "url": SOURCE, "licence": LICENSE,
                   "snapshot": snapshot["osm3s"]["timestamp_osm_base"],
                   "scope": "BMA relation 92277 and active urban rail route relations. Platform points retain the original OSM footprint.",
                   "association": "Route membership when present, otherwise rail mode, network and distance to route stop or station."},
        "countsByLine": {line: counts[line] for line in LINES},
        "withPlatformByLine": {line: covered[line] for line in LINES},
        "stationPoints": len(stations),
        "platformPoints": len(points) - len(stations),
    }
    (pack.DATA / "stations.geojson").write_bytes(pack.encode(output) + b"\n")
    buffer = transform(union_all(buffers).simplify(2, preserve_topology=True), UNPROJECT, interleaved=False)
    pack.bundle("transit", {"stations": output, "buffers": pack.collection([feature(buffer)])})
    print(json.dumps({k: v for k, v in output.items() if k != "features"}, indent=2))
    print(f"Unclassified urban station tags: {notes}. Unsupported platform geometries: {missing_platforms}.")


if __name__ == "__main__":
    main()
