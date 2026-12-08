"""Build the Chennai Central meshes and exports from the cached inputs."""

import json
import math
import re
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path

from PIL import Image
from pyproj import Transformer
from shapely import constrained_delaunay_triangles, make_valid, orient_polygons, segmentize, transform, union_all
from shapely.geometry import LineString, Polygon, box, mapping, shape
from shapely.ops import polygonize
from shapely.strtree import STRtree

from export import write_exports
from fetch_overture import BOUNDS, RELEASE


ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
CRS = "EPSG:32644"
TERRAIN_FILE = "copernicus-N13-E080.tif"
TERRAIN_URL = ("https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/"
               "Copernicus_DSM_COG_10_N13_00_E080_00_DEM/Copernicus_DSM_COG_10_N13_00_E080_00_DEM.tif")
TO_METRES = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
TO_LONLAT = Transformer.from_crs(CRS, "EPSG:4326", always_xy=True)
LEVEL_METRES = 3.2
ROAD_WIDTHS = {"motorway": 16, "trunk": 13, "primary": 12, "secondary": 9, "tertiary": 7,
               "residential": 5, "unclassified": 5, "service": 3.5, "living_street": 4,
               "footway": 1.4, "path": 1.2, "cycleway": 2, "pedestrian": 3, "steps": 1.6,
               "track": 3}


def polygons(geometry):
    if geometry.is_empty:
        return
    if isinstance(geometry, Polygon):
        yield geometry
    elif hasattr(geometry, "geoms"):
        for child in geometry.geoms:
            yield from polygons(child)


def number(value, length=False):
    if value is None:
        return None
    result = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(m|ft|'|feet)?\s*", str(value))
    if not result or (result[2] and not length):
        return None
    return float(result[1]) * (0.3048 if result[2] in ("ft", "'", "feet") else 1)


def dimensions(properties, footprint_area):
    height = number(properties.get("height"), length=True)
    floors = number(properties.get("building:levels", properties.get("floors")))
    base_height = number(properties.get("min_height"), length=True)
    if base_height is None:
        base_height = (number(properties.get("building:min_level")) or 0) * LEVEL_METRES
    category = properties.get("building", properties.get("class"))
    if height and height > base_height:
        return height, base_height, "tagged_height"
    if floors and floors * LEVEL_METRES > base_height:
        roof = number(properties.get("roof:height"), length=True) or 0
        return floors * LEVEL_METRES + roof, base_height, "from_levels"
    default = {"house": 6.4, "apartments": 12.8, "shed": 3.2, "garage": 3.2,
               "roof": 4, "industrial": 8, "warehouse": 8, "retail": 6.4,
               "commercial": 9.6, "office": 12.8, "school": 9.6, "hospital": 12.8,
               "train_station": 10, "detached": 6.4, "hut": 3.2}.get(category)
    if default is None:
        default = 4.8 if footprint_area < 90 else 7.2 if footprint_area < 450 else 10.0
    return max(default, base_height + LEVEL_METRES), base_height, "estimated"


class Terrain:
    def __init__(self, bounds, origin):
        self.bounds = bounds
        self.origin = origin
        self.columns = math.ceil((bounds[2] - bounds[0]) / 30)
        self.rows = math.ceil((bounds[3] - bounds[1]) / 30)
        with Image.open(DATA / TERRAIN_FILE) as raster:
            dx, dy, _ = raster.tag_v2[33550]
            _, _, _, left, top, _ = raster.tag_v2[33922]
            pixels = raster.load()

            def sample(x, y):
                lon, lat = TO_LONLAT.transform(x + origin[0], y + origin[1])
                col, row = (lon - left) / dx, (top - lat) / dy
                i, j = math.floor(col), math.floor(row)
                values = [pixels[i, j], pixels[i + 1, j], pixels[i, j + 1], pixels[i + 1, j + 1]]
                if not all(math.isfinite(value) and value > -500 for value in values):
                    raise ValueError(f"Missing elevation at {lon}, {lat}")
                return self.interpolate(values, col - i, row - j)

            samples = [sample(*self.xy(i, j)) for j in range(self.rows + 1) for i in range(self.columns + 1)]
        self.minimum = min(samples)
        self.maximum = max(samples)
        self.samples = [height - self.minimum for height in samples]

    @staticmethod
    def interpolate(values, u, v):
        a, b, c, d = values
        return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v

    def xy(self, column, row):
        west, south, east, north = self.bounds
        return west + (east - west) * column / self.columns, south + (north - south) * row / self.rows

    def point(self, column, row):
        return (*self.xy(column, row), self.samples[row * (self.columns + 1) + column])

    def height(self, x, y):
        west, south, east, north = self.bounds
        col = min(self.columns, max(0, (x - west) / (east - west) * self.columns))
        row = min(self.rows, max(0, (y - south) / (north - south) * self.rows))
        i, j = min(self.columns - 1, int(col)), min(self.rows - 1, int(row))
        a, b, c, d = (self.point(i, j)[2], self.point(i + 1, j)[2],
                      self.point(i, j + 1)[2], self.point(i + 1, j + 1)[2])
        u, v = col - i, row - j
        # Use the same diagonal as the terrain mesh so draped vertices touch it.
        if u >= v:
            return a + (b - a) * (u - v) + (d - a) * v
        return a + (c - a) * (v - u) + (d - a) * u

    def triangles(self):
        for j in range(self.rows):
            for i in range(self.columns):
                a, b, c, d = self.point(i, j), self.point(i + 1, j), self.point(i, j + 1), self.point(i + 1, j + 1)
                yield (a, b, d)
                yield (a, d, c)

    def boundary(self):
        return ([self.point(i, 0) for i in range(self.columns)]
                + [self.point(self.columns, j) for j in range(self.rows)]
                + [self.point(i, self.rows) for i in range(self.columns, 0, -1)]
                + [self.point(0, j) for j in range(self.rows, 0, -1)])


def tags(element):
    return {tag.attrib["k"]: tag.attrib["v"] for tag in element.findall("tag")}


def is_building(value):
    return value not in (None, "no", "construction", "demolished", "ruins")


def category(properties):
    if is_building(properties.get("building:part")):
        return "part"
    if is_building(properties.get("building")):
        return "building"
    if properties.get("natural") == "water" or properties.get("waterway") == "riverbank":
        return "water"
    if properties.get("leisure") in ("park", "garden", "nature_reserve", "recreation_ground") or properties.get("landuse") in ("forest", "grass", "village_green", "recreation_ground"):
        return "green"
    return None


def osm_features(project, boundary):
    root = ET.parse(DATA / "osm.xml").getroot()
    nodes = {n.attrib["id"]: project(float(n.attrib["lon"]), float(n.attrib["lat"])) for n in root.iterfind("node")}
    ways, relations = {}, []
    for element in root.iterfind("way"):
        refs = [ref.attrib["ref"] for ref in element.iterfind("nd")]
        if len(refs) >= 2 and all(ref in nodes for ref in refs):
            ways[element.attrib["id"]] = (LineString([nodes[ref] for ref in refs]), tags(element))

    consumed = set()
    for relation in root.iterfind("relation"):
        properties = tags(relation)
        kind = category(properties)
        if not kind or properties.get("type") != "multipolygon":
            continue
        members = [m.attrib for m in relation.iterfind("member") if m.attrib["type"] == "way"]
        outer = [m["ref"] for m in members if m.get("role", "") in ("outer", "")]
        inner = [m["ref"] for m in members if m.get("role") == "inner"]
        if not outer or not all(ref in ways for ref in outer + inner):
            continue
        area = union_all(list(polygonize([ways[ref][0] for ref in outer])))
        if inner:
            area = area.difference(union_all(list(polygonize([ways[ref][0] for ref in inner]))))
        if not area.is_empty:
            relations.append((kind, area, properties, f"relation/{relation.attrib['id']}"))
            consumed.update((ref, kind) for ref in outer + inner)

    for identifier, (line, properties) in ways.items():
        kind = category(properties)
        if kind and line.is_closed and len(line.coords) >= 4 and (identifier, kind) not in consumed:
            relations.append((kind, make_valid(Polygon(line.coords)), properties, f"way/{identifier}"))
        buried = properties.get("tunnel") not in (None, "no") or properties.get("location") == "underground"
        if buried or not line.intersects(boundary):
            continue
        highway = properties.get("highway", "").removesuffix("_link")
        bridge = properties.get("bridge") not in (None, "no")
        if highway in ROAD_WIDTHS:
            width = number(properties.get("width"), length=True) or ROAD_WIDTHS[highway]
            if properties.get("area") == "yes" and line.is_closed and len(line.coords) >= 4:
                area = make_valid(Polygon(line.coords))
            else:
                area = line.buffer(width / 2, quad_segs=2)
            relations.append(("bridges" if bridge else "roads", area, properties, f"way/{identifier}"))
        if properties.get("railway") in ("rail", "light_rail", "subway", "tram", "narrow_gauge"):
            relations.append(("bridges" if bridge else "rail", line.buffer(1.25, quad_segs=2), properties, f"way/{identifier}"))

    features = defaultdict(list)
    for kind, geometry, properties, identifier in relations:
        if geometry.intersects(boundary):
            pieces = list(polygons(geometry.intersection(boundary)))
            if pieces:
                features[kind].append((union_all(pieces), properties, identifier))
    return features


def footprints(osm, project, boundary):
    footprints = [geometry for geometry, _, _ in osm["building"] + osm["part"]]
    index = STRtree(footprints)
    parts = [geometry for geometry, _, _ in osm["part"]]
    part_index = STRtree(parts)
    for geometry, props, identifier in osm["building"]:
        overlapping = part_index.query(geometry, predicate="intersects")
        if len(overlapping):
            geometry = geometry.difference(union_all([parts[i] for i in overlapping]))
        yield geometry, props, identifier, "OpenStreetMap", False
    for geometry, props, identifier in osm["part"]:
        yield geometry, props, identifier, "OpenStreetMap", True
    for feature in json.loads((DATA / "overture.geojson").read_bytes())["features"]:
        geometry = make_valid(transform(shape(feature["geometry"]), project, interleaved=False)).intersection(boundary)
        geometry = union_all(list(polygons(geometry)))
        if geometry.area < 4:
            continue
        nearby = index.query(geometry, predicate="intersects")
        if len(nearby) and geometry.intersection(union_all([footprints[i] for i in nearby])).area >= geometry.area * 0.35:
            continue
        props = feature["properties"]
        yield geometry, props, props["id"], "Overture Maps", False


def triangles(geometry):
    for piece in polygons(geometry):
        for triangle in constrained_delaunay_triangles(piece).geoms:
            yield list(orient_polygons(triangle).exterior.coords)[:3]


def surface(geometry, height_at):
    for triangle in triangles(segmentize(geometry, 14)):
        yield tuple((x, y, height_at(x, y)) for x, y in triangle)


def walls(bottom, top):
    for i, a in enumerate(bottom):
        j = (i + 1) % len(bottom)
        yield (a, bottom[j], top[j])
        yield (a, top[j], top[i])


def extrude(geometry, low, high):
    for part in polygons(orient_polygons(geometry)):
        for triangle in triangles(part):
            yield tuple((x, y, high) for x, y in triangle)
            yield tuple((x, y, low) for x, y in reversed(triangle))
        for ring in [part.exterior, *part.interiors]:
            xy = list(ring.coords)[:-1]
            yield from walls([(x, y, low) for x, y in xy], [(x, y, high) for x, y in xy])


def main():
    west, south, east, north = BOUNDS
    sw, se, ne, nw = [TO_METRES.transform(x, y) for x, y in ((west, south), (east, south), (east, north), (west, north))]
    left, bottom, right, top = max(sw[0], nw[0]), max(sw[1], se[1]), min(ne[0], se[0]), min(ne[1], nw[1])
    origin = ((left + right) / 2, (bottom + top) / 2)
    extent = (left - origin[0], bottom - origin[1], right - origin[0], top - origin[1])

    def project(lon, lat):
        east, north = TO_METRES.transform(lon, lat)
        return east - origin[0], north - origin[1]

    def unproject(x, y):
        return TO_LONLAT.transform(x + origin[0], y + origin[1])

    boundary = box(*extent)
    terrain = Terrain(extent, origin)
    osm = osm_features(project, boundary)
    layers = defaultdict(list, terrain=list(terrain.triangles()))
    rim = terrain.boundary()
    layers["base"].extend(walls([(x, y, -16) for x, y, _ in rim], rim))
    layers["base"].extend(tuple((x, y, -16) for x, y in reversed(t)) for t in triangles(boundary))
    offsets = {"green": 0.65, "water": 1.1, "roads": 1.45, "rail": 1.85, "bridges": 5.8}
    for layer, offset in offsets.items():
        area = union_all([geometry for geometry, _, _ in osm[layer]])
        layers[layer].extend(surface(area, lambda x, y: terrain.height(x, y) + offset))

    building_features = []
    ranges = defaultdict(list)
    counts, sources = Counter(), Counter()
    for geom, props, identifier, source, part in footprints(osm, project, boundary):
        pieces = [piece for piece in polygons(geom) if piece.area >= 1]
        if not pieces:
            continue
        geom = union_all(pieces)
        height, base, method = dimensions(props, geom.area)
        floor = terrain.height(*geom.representative_point().coords[0])
        # Seat walls to the local terrain edge while keeping the roof level.
        edge_min = min(terrain.height(x, y) for p in pieces for x, y in p.exterior.coords)
        lower = floor + base if base else min(floor, edge_min) - 0.15
        features_index = len(building_features)
        name = props.get("name:en") or props.get("name")
        record = {"id": identifier, "name": name, "source": source, "part": part,
                  "height_m": round(height, 2), "min_height_m": round(base, 2),
                  "ground_z_m": round(floor, 2), "height_method": method,
                  "class": props.get("building", props.get("class")), "datasets": props.get("datasets")}
        footprint = transform(orient_polygons(geom), unproject, interleaved=False)
        building_features.append({"type": "Feature", "properties": record, "geometry": mapping(footprint)})
        layers[method].extend(extrude(geom, lower, floor + height))
        ranges[method].append((len(layers[method]), features_index))
        counts[method] += 1
        sources[source] += 1

    stats = {
        "bounds": list(BOUNDS), "model_bounds": list(extent), "area_km2": round(boundary.area / 1e6, 2),
        "crs": CRS, "origin_en": list(origin), "origin_lonlat": list(unproject(0, 0)),
        "elevation_zero_m": round(terrain.minimum, 3), "sampled_elevation_max_m": round(terrain.maximum, 3),
        "terrain_source": "Copernicus DEM GLO-30", "terrain_url": TERRAIN_URL,
        "terrain_grid": [terrain.columns + 1, terrain.rows + 1], "overture_release": RELEASE,
        "osm_source_features": {key: len(value) for key, value in osm.items()},
        "height_methods": dict(counts), "building_sources": dict(sources),
        "building_parts": sum(feature["properties"]["part"] for feature in building_features),
        "triangle_counts": {name: len(faces) for name, faces in layers.items()},
    }
    write_exports(ROOT, layers, building_features, ranges, stats)
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
