"""Check result coordinates against the downloaded OSM geometry."""

import json
import math
import xml.etree.ElementTree as ET
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"


def join_rings(sections):
    pending = sections[:]
    while pending:
        ring = pending.pop()
        while ring[0] != ring[-1]:
            for index, section in enumerate(pending):
                if ring[-1] in (section[0], section[-1]):
                    pending.pop(index)
                    ring += (section if ring[-1] == section[0] else section[::-1])[1:]
                    break
            else:
                raise ValueError("An OSM outer ring has a gap")
        yield ring


def geometries(filename, name=None):
    root = ET.parse(DATA / "reference" / f"{filename}.osm").getroot()
    nodes = {node.get("id"): (float(node.get("lon")), float(node.get("lat"))) for node in root.findall("node")}
    ways = {way.get("id"): [nodes[ref.get("ref")] for ref in way.findall("nd")] for way in root.findall("way")}
    if name:
        return [ways[way.get("id")] for way in root.findall("way")
                if any(tag.get("k") == "name:en" and tag.get("v") == name for tag in way.findall("tag"))]
    relation = root.find("relation")
    if relation is None:
        return list(ways.values())
    sections = [ways[member.get("ref")] for member in relation.findall("member")
                if member.get("type") == "way" and member.get("role") == "outer"]
    return list(join_rings(sections))


def inside(lon, lat, ring):
    return len(ring) > 3 and ring[0] == ring[-1] and sum(
        (a[1] > lat) != (b[1] > lat) and lon < (b[0] - a[0]) * (lat - a[1]) / (b[1] - a[1]) + a[0]
        for a, b in zip(ring, ring[1:])) % 2 == 1


def metres_to_segment(lon, lat, a, b):
    x, y = (lon - a[0]) * 108000, (lat - a[1]) * 111195
    dx, dy = (b[0] - a[0]) * 108000, (b[1] - a[1]) * 111195
    t = max(0, min(1, (x * dx + y * dy) / (dx * dx + dy * dy))) if dx or dy else 0
    return math.hypot(x - t * dx, y - t * dy)


checks = {
    "Silom": geometries("silom", "Si Lom Road"),
    "Sukhumvit Soi 11": geometries("sukhumvit-11") + geometries("sukhumvit-11-south"),
    "Khao San Road": geometries("khao-san"),
    "Lumphini Park": geometries("lumphini"),
    "Chulalongkorn University": geometries("campus"),
    "Suvarnabhumi": geometries("airport"),
}
checks.update({"สีลม": checks["Silom"], "ถนนข้าวสาร": checks["Khao San Road"], "สวนลุมพินี": checks["Lumphini Park"]})
data = json.loads((DATA / "measurements.json").read_bytes())
for engine in ("old", "full"):
    for row in data[engine]["queries"]:
        lines = checks.get(row["query"])
        if not lines:
            continue
        print(engine, row["query"])
        for result in row["results"]:
            lon, lat = result["lon"], result["lat"]
            distance = min(metres_to_segment(lon, lat, a, b) for line in lines for a, b in zip(line, line[1:]))
            detail = "inside" if any(inside(lon, lat, line) for line in lines) else f"{distance:.0f} m"
            print(f"  {result['name']} ({result['kind']}): {detail}")
