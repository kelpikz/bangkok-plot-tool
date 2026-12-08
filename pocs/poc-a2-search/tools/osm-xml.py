"""Read the two local OSM API responses with isolated Python."""

import json
import math
import xml.etree.ElementTree as ET
from pathlib import Path

SOURCE = Path(__file__).resolve().parents[1] / "data" / "source"


def convert(filename):
    root = ET.parse(SOURCE / filename).getroot()
    nodes = {n.attrib["id"]: (float(n.attrib["lon"]), float(n.attrib["lat"])) for n in root.findall("node")}
    for element in root:
        tags = {tag.attrib["k"]: tag.attrib["v"] for tag in element.findall("tag")}
        if not (tags.get("name") or tags.get("addr:housename")):
            continue
        if element.tag == "node":
            points = [nodes[element.attrib["id"]]]
        elif element.tag == "way":
            refs = [child.attrib["ref"] for child in element.findall("nd")]
            if not refs or any(ref not in nodes for ref in refs):
                continue
            points = [nodes[ref] for ref in refs]
        else:
            continue
        result = {"type": element.tag, "id": int(element.attrib["id"]), "tags": tags}
        lon, lat = points[0]
        if len(points) > 3 and points[0] == points[-1]:
            planar = [(x - lon, y - lat) for x, y in points]
            crosses = [a * d - b * c for (a, b), (c, d) in zip(planar, planar[1:])]
            signed = sum(crosses)
            if signed:
                x, y = (sum((a[axis] + b[axis]) * cross / (3 * signed)
                            for a, b, cross in zip(planar, planar[1:], crosses)) for axis in (0, 1))
                result["lon"], result["lat"] = lon + x, lat + y
                result["area"] = abs(signed) / 2 * 111195 ** 2 * math.cos(math.radians(lat))
                yield result
                continue
        result["lon"], result["lat"] = (sum(axis) / len(points) for axis in zip(*points))
        yield result


records = [row for name in ("mahanakhon.osm", "siam-paragon.osm") for row in convert(name)]
(SOURCE / "local-osm.json").write_text(json.dumps(records, ensure_ascii=False), encoding="utf-8")
