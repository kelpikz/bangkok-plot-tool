"""Build EPSG:4326 GeoJSON and measure the source layers. Run with python -I."""

import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[1]
LAW_NOTES = ROOT.parents[1] / "notes" / "research" / "01-bangkok-city-plan.md"
DEFAULT_CACHE = Path(tempfile.gettempdir()) / "bma-zoning-snapshots"
THAI_DIGITS = str.maketrans("๐๑๒๓๔๕๖๗๘๙", "0123456789")
PLANS = ("2556", "2568-draft")
OVERLAYS = {
    "2556": {
        "open-space-areas": ("OSPA_TYPE", "OPSA_CODE", "OSPA_NAME", None),
        "open-space-lines": ("OSPL_TYPE", "OSPL_CODE", "OSPL_NAME", None),
        "planned-roads-lines": ("TPL_TYPE", "TPL_CODE", "TPL_NAME", "TPL_WIDTH"),
        "planned-roads-areas": ("TPP_TYPE", "TPP_CODE", "TPP_NAME", "TPP_WIDTH"),
    },
    "2568-draft": {
        "open-space-parks": ("MainCode", "Code_NO", "Name", None),
        "open-space-roadside": ("OPS_TYPE", "CODE_NO", "RoadName", None),
        "open-space-waterfront": ("ID_NAME", "CODE_NO", "NAME", None),
        "planned-roads-areas": ("ประเภทถนน", "สัญลักษณ์", "Name", "RideofWay"),
    },
}
PLOTS = {
    "Silom": (100.52945, 13.72904),
    "Sathorn": (100.52570, 13.72259),
    "Asok": (100.55983, 13.73790),
    "Bang Na": (100.60870, 13.66935),
    "Min Buri": (100.72170, 13.81367),
}
ROADS = ("Rama IV Road", "Sukhumvit Road", "Ratchadaphisek Road", "Rama III Road", "Charoen Krung Road")
ROAD_NAMES = {
    "Rama IV Road": ("rama iv", "rama iv road", "rama 4", "rama 4 road", "ถนนพระรามที่ 4"),
    "Sukhumvit Road": ("sukhumvit", "sukhumvit road", "ถนนสุขุมวิท"),
    "Ratchadaphisek Road": ("ratchadaphisek", "ratchadaphisek road", "ถนนรัชดาภิเษก"),
    "Rama III Road": ("rama iii", "rama iii road", "rama 3", "rama 3 road", "ถนนพระรามที่ 3"),
    "Charoen Krung Road": ("charoen krung", "charoen krung road", "ถนนเจริญกรุง"),
}
CORRIDOR_CLASSES = {"ถนน", "ถนนเดิมขยาย", "ถนนโครงการ", "ทางรถไฟ", "น้ำ"}
COMPARISON_LAYERS = ("zones", *OVERLAYS["2556"], "treatment-plants", "drainage-projects", "treatment-areas")
DISPLAY_TOLERANCE_M = 2
ROAD_BUFFER_M = 50
ROAD_SAMPLE_M = 10


def read_snapshot(cache, layer, plan):
    with gzip.open(cache / f"{layer}-{plan}.json.gz", "rt", encoding="utf-8") as source:
        return json.load(source)


def write_bytes(path, content):
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_bytes(content)
    temporary.replace(path)


def encode_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def normalize(value):
    if isinstance(value, str):
        return value.strip().translate(THAI_DIGITS) or None
    return value


def legal_ratios():
    limits = {}
    table = LAW_NOTES.read_text(encoding="utf-8").split("| Zone | Map colour and purpose", 1)[1].split("\n\n", 1)[0]
    for line in table.splitlines():
        columns = [value.strip() for value in line.strip("|").split("|")]
        if len(columns) < 6 or not re.fullmatch(r"[ก-ฮ]+\.\d*", columns[0]):
            continue
        zone, far, osr = columns[0], columns[3], columns[4]
        limits[zone] = (
            None if far == "No plan ratio specified" else float(far.removesuffix(":1")),
            None if osr == "No plan ratio specified" else float(osr.removesuffix("%")),
        )
    if len(limits) != 26:
        raise ValueError(f"Expected 26 legal table rows, found {len(limits)}")
    return limits


def polygon_parts(geometry):
    if geometry.is_empty:
        return []
    if geometry.geom_type == "Polygon":
        return [geometry]
    if hasattr(geometry, "geoms"):
        return [part for child in geometry.geoms for part in polygon_parts(child)]
    return []


def repair_polygon(geometry):
    if geometry.is_valid:
        return geometry
    repaired = shapely.make_valid(geometry, method="structure", keep_collapsed=False)
    return shapely.union_all(polygon_parts(repaired))


def feature_geometry(feature, invalid):
    if feature["geometry"] is None:
        invalid.append({"id": feature["id"], "reason": "Missing geometry", "output": "null"})
        return None
    geometry = shape(feature["geometry"])
    if geometry.is_empty or not geometry.is_valid:
        reason = shapely.is_valid_reason(geometry) if not geometry.is_empty else "Empty geometry"
        if "Polygon" in geometry.geom_type:
            geometry = repair_polygon(geometry)
        else:
            geometry = shapely.make_valid(geometry)
        invalid.append({"id": feature["id"], "reason": reason, "output": "null" if geometry.is_empty else "repaired"})
    if geometry.is_empty:
        return None
    if not geometry.is_valid:
        raise ValueError(f"Feature {feature['id']} has no valid geometry after repair")
    return shapely.orient_polygons(geometry)


def zone_properties(properties, plan, limits):
    if plan == "2556":
        zone, subzone, far, osr = (properties[key] for key in ("LUP_ZONE", "LUP_SUBZON", "LUP_FAR", "LUP_OSR"))
    else:
        zone, subzone, far, osr = (properties[key] for key in ("GROUP_BLOC", "BLOCK_CODE", "FAR", "OSR"))
    zone = normalize(zone)
    far_law, osr_law = limits.get(zone, (None, None)) if plan == "2556" else (None, None)
    return dict(zone=zone, subzone=normalize(subzone), far_layer=far, osr_layer=osr, far_law=far_law, osr_law=osr_law)


def overlay_properties(properties, fields):
    kind, code, name, width = fields
    result = dict(kind=normalize(properties.get(kind)), code=normalize(properties.get(code)), name=normalize(properties.get(name)))
    if width:
        result["row_width_m"] = properties[width]
    return result


def normalize_layer(snapshot, plan, fields, limits):
    rows, geometries, invalid = [], [], []
    for feature in snapshot["features"]:
        properties = feature["properties"]
        props = zone_properties(properties, plan, limits) if fields is None else overlay_properties(properties, fields)
        props.update(plan=plan, source_url=snapshot["source_url"], fetched_at=snapshot["fetched_at"])
        geometry = feature_geometry(feature, invalid)
        rows.append(dict(
            type="Feature", id=properties[snapshot["id_field"]], properties=props,
            geometry=mapping(geometry) if geometry is not None else None,
        ))
        geometries.append(geometry)
    return rows, geometries, invalid


def write_layer(output, name, rows):
    encoded = encode_json(dict(type="FeatureCollection", features=rows))
    compressed = gzip.compress(encoded, compresslevel=9, mtime=0)
    write_bytes(output / f"{name}.geojson", encoded)
    write_bytes(output / f"{name}.geojson.gz", compressed)
    return dict(raw=len(encoded), gzip=len(compressed))


def get_boundary(snapshot):
    bangkok = [row for row in snapshot["features"] if row["properties"]["CHANGWAT_CODE"] == "10"]
    district_count = len({row["properties"]["DISTRICT_CODE"] for row in bangkok})
    if district_count != 50:
        raise ValueError(f"Expected 50 BMA districts, found {district_count}")
    return shapely.union_all([repair_polygon(project(shape(row["geometry"]))) for row in bangkok]), len(bangkok)


def boundary_coverage(union, boundary):
    gaps = boundary.difference(union)
    outside = union.difference(boundary)
    gap_parts = polygon_parts(gaps)
    return {
        "union_m2": union.area, "covered_m2": union.intersection(boundary).area,
        "gaps_m2": gaps.area, "gap_parts": len(gap_parts),
        "gap_parts_over_1_m2": sum(piece.area > 1 for piece in gap_parts),
        "outside_m2": outside.area, "outside_parts": len(polygon_parts(outside)),
    }


def coverage(geometries, boundary, outline):
    union = shapely.union_all(geometries)
    left, right = shapely.STRtree(geometries).query(geometries, predicate="intersects")
    pairs = left < right
    intersections = shapely.intersection(geometries[left[pairs]], geometries[right[pairs]])
    area_pairs = shapely.area(intersections) > 0
    overlaps = shapely.union_all(intersections[area_pairs])
    overlap_parts = polygon_parts(overlaps)
    result = {
        **boundary_coverage(union, boundary),
        "overlap_m2": overlaps.area, "overlap_parts": len(overlap_parts),
        "overlap_parts_over_1_m2": sum(piece.area > 1 for piece in overlap_parts),
        "overlap_pairs": int(area_pairs.sum()),
        "overlap_m2_inside_boundary": overlaps.intersection(boundary).area,
    }
    if outline is not None:
        result["draft_outline"] = boundary_coverage(union, outline)
    return result


def linear_parts(geometry):
    if geometry.is_empty:
        return []
    if geometry.geom_type == "LineString":
        return [geometry]
    if hasattr(geometry, "geoms"):
        return [part for child in geometry.geoms for part in linear_parts(child)]
    return []


def osm_roads(snapshot, boundary):
    roads = {name: [] for name in ROADS}
    names = {alias: name for name, aliases in ROAD_NAMES.items() for alias in aliases}
    for way in snapshot["elements"]:
        tags = way["tags"]
        name = names.get(tags.get("name:en", "").strip().lower()) or names.get(normalize(tags.get("name", "")))
        if name and tags["highway"] in {"primary", "trunk"}:
            geometry = LineString([(point["lon"], point["lat"]) for point in way["geometry"]])
            roads[name].extend(linear_parts(project(geometry).intersection(boundary)))
    if missing := [name for name, lines in roads.items() if not lines]:
        raise ValueError(f"No primary or trunk OSM data for {missing}")
    return roads


def weighted_quantiles(distances, weights):
    order = distances.argsort()
    thresholds = np.array([0.5, 0.9]) * weights.sum()
    return np.interp(thresholds, np.cumsum(weights[order]) - weights[order] / 2, distances[order]).tolist()


def road_alignment(geometries, roads):
    boundaries = shapely.boundary(geometries)
    index = shapely.STRtree(boundaries)
    result, normals, offsets, fit_weights = {}, [], [], []
    for name, ways in roads.items():
        centerlines = shapely.union_all(ways)
        corridor = centerlines.buffer(ROAD_BUFFER_M)
        nearby = boundaries[index.query(corridor, predicate="intersects")]
        lines = linear_parts(shapely.union_all(shapely.intersection(nearby, corridor), grid_size=0.01))
        points, weights = [], []
        for line in lines:
            sample_count = max(1, int(np.ceil(line.length / ROAD_SAMPLE_M)))
            chainages = (np.arange(sample_count) + 0.5) * line.length / sample_count
            points.extend(shapely.line_interpolate_point(line, chainages))
            weights.extend([line.length / sample_count] * sample_count)
        points, weights = np.array(points), np.array(weights)

        segments = np.array([
            LineString([start, end])
            for line in linear_parts(centerlines)
            for start, end in zip(line.coords, list(line.coords)[1:]) if start != end
        ])
        nearest = segments[shapely.STRtree(segments).query_nearest(points, all_matches=False)[1]]
        distances = shapely.distance(points, nearest)
        median, p90 = weighted_quantiles(distances, weights)
        result[name] = dict(
            road_m=centerlines.length, edge_m=float(weights.sum()), samples=len(points),
            median_m=median, p90_m=p90,
        )

        starts = shapely.get_coordinates(shapely.get_point(nearest, 0))
        ends = shapely.get_coordinates(shapely.get_point(nearest, -1))
        tangents = ends - starts
        direction = np.column_stack((-tangents[:, 1], tangents[:, 0]))
        direction /= np.linalg.norm(direction, axis=1)[:, None]
        displacement = starts - shapely.get_coordinates(points)
        normals.append(direction)
        offsets.append(np.sum(direction * displacement, axis=1))
        fit_weights.append(weights / weights.sum())

    design, observed, weights = np.concatenate(normals), np.concatenate(offsets), np.concatenate(fit_weights)
    scale = np.sqrt(weights)
    shift = np.linalg.lstsq(design * scale[:, None], observed * scale, rcond=None)[0]
    residual = np.abs(observed - design @ shift)
    return {
        "roads": result, "fit_easting_m": float(shift[0]), "fit_northing_m": float(shift[1]),
        "normal_distances_m": weighted_quantiles(np.abs(observed), weights),
        "fit_residuals_m": weighted_quantiles(residual, weights),
    }


def identify_shape(geometry):
    if "x" in geometry:
        return Point(geometry["x"], geometry["y"])
    if "paths" in geometry:
        return shapely.MultiLineString(geometry["paths"])
    rings = [shapely.LinearRing(ring) for ring in geometry["rings"]]
    shells = [shapely.Polygon(ring) for ring in rings if not ring.is_ccw]
    holes = [[] for _ in shells]
    for ring in rings:
        if ring.is_ccw:
            point = shapely.Polygon(ring).representative_point()
            candidates = [i for i, shell in enumerate(shells) if shell.covers(point) and shell.area > shapely.Polygon(ring).area]
            parent = min(candidates, key=lambda i: shells[i].area)
            holes[parent].append(ring)
    return shapely.MultiPolygon([shapely.Polygon(shell.exterior, voids) for shell, voids in zip(shells, holes)])


def compare_layers(original, copy, identified_original, identified_copy):
    old = {feature["properties"][original["id_field"]]: feature for feature in original["features"]}
    new = {feature["properties"][copy["id_field"]]: feature for feature in copy["features"]}
    old_fields = {field["name"]: field["type"] for field in original["fields"]}
    new_fields = {field["name"]: field["type"] for field in copy["fields"]}
    common = old_fields.keys() & new_fields.keys()
    geometry, changed_fields = Counter(), Counter()
    changed_features = 0
    max_hausdorff_m = 0
    for key in old.keys() & new.keys():
        a, b = old[key], new[key]
        fields = [
            field for field in common if field in a["properties"] and field in b["properties"]
            and a["properties"][field] != b["properties"][field]
        ]
        changed_features += bool(fields)
        changed_fields.update(fields)
        if identified_copy is not None:
            left, right = identified_original[str(key)], identified_copy[str(key)]
            parser = identify_shape
        else:
            left, right = a["geometry"], b["geometry"]
            parser = shape
        if left is None or right is None:
            label = "both_null" if left is None and right is None else "one_null"
        elif left == right:
            label = "exact"
        else:
            left_shape, right_shape = parser(left), parser(right)
            if shapely.equals_exact(left_shape, right_shape, tolerance=0, normalize=True):
                label = "exact"
            elif left_shape.equals(right_shape):
                label = "topologically_equal"
            else:
                label = "different"
                if identified_copy is None:
                    left_shape, right_shape = project(left_shape), project(right_shape)
                max_hausdorff_m = max(max_hausdorff_m, left_shape.hausdorff_distance(right_shape))
        geometry[label] += 1
    return {
        "counts": [len(old), len(new)], "original_only_ids": sorted(old.keys() - new.keys()),
        "copy_only_ids": sorted(new.keys() - old.keys()), "geometry": geometry,
        "changed_features": changed_features, "changed_fields": changed_fields,
        "original_only_fields": sorted(old_fields.keys() - new_fields.keys()),
        "copy_only_fields": sorted(new_fields.keys() - old_fields.keys()),
        "type_changes": sorted(field for field in common if old_fields[field] != new_fields[field]),
        "geometry_endpoint": "identify" if identified_copy is not None else "query",
        "max_hausdorff_m": max_hausdorff_m,
    }


def zone_metrics(rows, geometries, invalid, boundary, roads, limits, outline):
    projected = [project(geometry) if geometry is not None else None for geometry in geometries]
    projected_invalid = [row["id"] for row, geo in zip(rows, projected) if geo is not None and not geo.is_valid]
    metric = np.array([repair_polygon(geo) if geo is not None else None for geo in projected])
    spatial = np.array([geo is not None for geo in metric])
    if any(geo.is_empty or not geo.is_valid for geo in metric[spatial]):
        raise ValueError("Projection produced a polygon that could not be repaired")

    counts = shapely.get_num_coordinates(geometries)
    density = np.sum(counts) / (np.nansum(shapely.length(shapely.boundary(metric))) / 1000)
    simplified = shapely.simplify(metric, DISPLAY_TOLERANCE_M, preserve_topology=True)
    simplified_rows = [
        dict(row, geometry=mapping(shapely.orient_polygons(unproject(geometry))) if geometry is not None else None)
        for row, geometry in zip(rows, simplified)
    ]
    display = encode_json(dict(type="FeatureCollection", features=simplified_rows))
    properties = [row["properties"] for row in rows]
    zones = Counter(row["zone"] for row in properties)
    mismatches = [
        dict(id=row["id"], **{key: props[key] for key in ("zone", "subzone", "far_layer", "osr_layer", "far_law", "osr_law")})
        for row, props in zip(rows, properties)
        if props["plan"] == "2556" and props["zone"] in limits and limits[props["zone"]] != (None, None)
        and (props["far_layer"], props["osr_layer"]) != limits[props["zone"]]
    ]
    plots = {}
    index = shapely.STRtree(geometries)
    for name, point in PLOTS.items():
        hits = index.query(Point(point), predicate="covered_by")
        plots[name] = [
            {key: properties[i][key] for key in ("zone", "subzone", "far_layer", "osr_layer", "far_law", "osr_law")}
            for i in sorted(hits)
        ]

    # Draft road and water polygons are included in coverage. Their neighbors provide the comparable zone edges.
    zoning = metric[spatial & np.array([props["zone"] not in CORRIDOR_CLASSES for props in properties])]
    return dict(
        coverage=coverage(metric[spatial], boundary, outline), counts=zones, invalid_source=invalid,
        projected_invalid=projected_invalid, output_invalid=int(np.sum(spatial & ~shapely.is_valid(geometries))),
        output_null=int(np.sum(~spatial)),
        mismatches=mismatches, plots=plots, alignment=road_alignment(zoning, roads),
        vertices=int(sum(counts)), vertices_per_km=float(density),
        vertices_per_feature_p50_p90=np.quantile(counts[spatial], [0.50, 0.90]).tolist(),
        simplified_vertices=int(shapely.get_num_coordinates(simplified).sum()),
        simplified_raw=len(display), simplified_gzip=len(gzip.compress(display, compresslevel=9, mtime=0)),
        simplified_feature_area_change_m2=float(np.nansum(np.abs(shapely.area(metric) - shapely.area(simplified)))),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--output-dir", type=Path, default=ROOT / "data")
    parser.add_argument("--dependency-dir", type=Path, help="Trusted directory containing installed GIS packages")
    args = parser.parse_args()
    if args.dependency_dir:
        sys.path.append(str(args.dependency_dir.resolve()))

    global np, shapely, Point, LineString, mapping, shape, project, unproject
    import numpy as np
    import shapely
    from shapely.geometry import LineString, Point, mapping, shape
    from pyproj import Transformer

    forward = Transformer.from_crs(4326, 32647, always_xy=True)
    reverse = Transformer.from_crs(32647, 4326, always_xy=True)

    def project(geometry):
        return shapely.transform(geometry, forward.transform, interleaved=False)

    def unproject(geometry):
        return shapely.transform(geometry, reverse.transform, interleaved=False)

    limits = legal_ratios()
    admin = read_snapshot(args.cache_dir, "admin-area", "bma")
    boundary, parts = get_boundary(admin)
    with gzip.open(args.cache_dir / "osm-primary-trunk.json.gz", "rt", encoding="utf-8") as source:
        osm = json.load(source)
    roads = osm_roads(osm, boundary)
    stats = dict(
        boundary_m2=boundary.area, boundary_subdistricts=parts, boundary_source=admin["source_url"],
        osm_date=osm["osm3s"]["timestamp_osm_base"], osm_source=osm["source_url"], points=PLOTS,
    )
    draft_boundary = read_snapshot(args.cache_dir, "plan-boundary", "2568-draft")
    outline = shapely.union_all([
        repair_polygon(project(shape(feature["geometry"]))) for feature in draft_boundary["features"]
    ])
    stats["draft_outline_m2"] = outline.area
    stats["draft_outline_diff_m2"] = outline.symmetric_difference(boundary).area
    stats["draft_outline_source"] = draft_boundary["source_url"]

    args.output_dir.mkdir(parents=True, exist_ok=True)
    tile_sources = []
    for plan in PLANS:
        for layer, fields in {"zones": None, **OVERLAYS[plan]}.items():
            name = f"{layer}-{plan}"
            snapshot = read_snapshot(args.cache_dir, layer, plan)
            rows, geometries, invalid = normalize_layer(snapshot, plan, fields, limits)
            entry = dict(count=len(rows), source=snapshot["source_url"], fetched_at=snapshot["fetched_at"], invalid_source=invalid)
            if layer == "zones":
                entry.update(zone_metrics(
                    rows, geometries, invalid, boundary, roads, limits, outline if plan == "2568-draft" else None,
                ))
            if fields and fields[-1]:
                entry["row_width_values"] = sorted({row["properties"]["row_width_m"] for row in rows}, key=str)
            entry.update(write_layer(args.output_dir, name, rows))
            stats[name] = entry
            tile_sources.append(f"-L{name.replace('-', '_')}:{args.output_dir / (name + '.geojson')}")
            print(f"{name}: {len(rows)} features, {len(invalid)} invalid at source", flush=True)

    stats["comparison"] = {}
    identified = []
    for suffix in ("", "-copy"):
        path = args.cache_dir / f"identify-2556{suffix}.json.gz"
        if path.exists():
            with gzip.open(path, "rt", encoding="utf-8") as source:
                identified.append(json.load(source))
        else:
            identified.append({})
    for layer in COMPARISON_LAYERS:
        stats["comparison"][layer] = compare_layers(
            read_snapshot(args.cache_dir, layer, "2556"), read_snapshot(args.cache_dir, layer, "2556-copy"),
            identified[0].get(layer), identified[1].get(layer),
        )

    if tippecanoe := shutil.which("tippecanoe"):
        temporary = args.output_dir / "bangkok-zoning.tmp.pmtiles"
        subprocess.run(
            [tippecanoe, "-f", "-o", str(temporary), "-Z7", "-z15", "--drop-densest-as-needed", *tile_sources],
            check=True,
        )
        temporary.replace(args.output_dir / "bangkok-zoning.pmtiles")
        stats["pmtiles_bytes"] = (args.output_dir / "bangkok-zoning.pmtiles").stat().st_size

    path = args.cache_dir / "metrics.json"
    write_bytes(path, (json.dumps(stats, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8"))
    print(f"Metrics: {path}")


if __name__ == "__main__":
    main()
