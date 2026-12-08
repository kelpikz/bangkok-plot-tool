"""Probe Overture's S3 GeoParquet and write the three POC exports."""

import json
import subprocess
import sys
import time
from pathlib import Path

import duckdb
import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "overture"
OUT = ROOT / "out"
STAC = "https://stac.overturemaps.org"
RELEASE = "2026-11-18.0"
BMA = (100.3279, 13.4939, 100.9385, 13.9551)
BMR = (99.85, 13.40, 101.00, 14.35)
SILOM = (100.525, 13.718, 100.540, 13.728)
THAILAND_ENVELOPE = (97.0, 5.5, 106.0, 21.0)


def sql_string(value):
    return "'" + str(value).replace("\\", "/").replace("'", "''") + "'"


def overlaps(box, target):
    west, south, east, north = box
    w, s, e, n = target
    return east >= w and north >= s and west <= e and south <= n


def bbox_filter(box):
    west, south, east, north = box
    return (f"bbox.xmax >= {west} AND bbox.ymax >= {south} "
            f"AND bbox.xmin <= {east} AND bbox.ymin <= {north}")


def get_json(url, filename):
    filename.parent.mkdir(parents=True, exist_ok=True)
    if not filename.exists():
        body = subprocess.check_output(["curl.exe", "-fsS", "--max-time", "30", url])
        json.loads(body)
        filename.write_bytes(body)
    return json.loads(filename.read_bytes())


def partitions(theme, feature, box):
    root = DATA / "stac" / theme / feature
    url = f"{STAC}/{RELEASE}/{theme}/{feature}/collection.json"
    collection = get_json(url, root / "collection.json")
    links = [link["href"] for link in collection["links"] if link["rel"] == "item"]
    extents = collection["extent"]["spatial"]["bbox"]
    if len(links) != 1 or len(extents) != 1:
        extents = extents[1:]
    assert len(links) == len(extents), "Expected one collection extent per STAC item"
    assert links == sorted(links), "Expected STAC items sorted by shard number"
    selected = []
    for link, extent in zip(links, extents, strict=True):
        if not overlaps(extent, box):
            continue
        item_id = link.rsplit("/", 1)[-1]
        item = get_json(link, root / item_id)
        assert item["bbox"] == extent, f"STAC item and collection bounds differ for {link}"
        selected.append(item["assets"]["aws"]["href"])
    print(f"{feature}: {len(selected)}/{len(links)} S3 shards", flush=True)
    return selected


class Probe:
    def __init__(self, task):
        self.logs = DATA / "queries" / task
        self.logs.mkdir(parents=True, exist_ok=True)
        self.conn = duckdb.connect(config={"extension_directory": str(DATA / "extensions"), "threads": 4})
        self.conn.execute("LOAD httpfs; LOAD spatial; SET s3_region='us-west-2'")
        self.conn.execute("SET enable_object_cache=true; SET enable_http_metadata_cache=true")
        self.conn.execute("SET profiling_mode='detailed'; SET profiling_coverage='ALL'")

    def query(self, name, sql, remote=False):
        sql = sql.strip()
        (self.logs / f"{name}.sql").write_text(sql + "\n", encoding="utf-8")
        profile = self.logs / f"{name}.profile.json"
        self.conn.execute(f"SET enable_profiling='json'; SET profiling_output={sql_string(profile)}")
        start = time.perf_counter()
        cursor = self.conn.execute(sql)
        columns = [column[0] for column in cursor.description]
        rows = [dict(zip(columns, row, strict=True)) for row in cursor.fetchall()]
        elapsed = time.perf_counter() - start
        self.conn.execute("PRAGMA disable_profiling")
        report = dict(seconds=round(elapsed, 4), remote=remote, rows=rows)
        if profile.exists():
            metrics = json.loads(profile.read_bytes())
            report["total_bytes_read"] = metrics.get("io", {}).get("total_bytes_read")
            report["http_stats"] = metrics.get("http_stats", metrics.get("HTTP_STATS"))
        (self.logs / f"{name}.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"{name}: {elapsed:.2f}s, {report.get('total_bytes_read')} bytes", flush=True)
        return rows


def relation(urls):
    return "read_parquet([" + ", ".join(map(sql_string, urls)) + "])"


def scan_buildings(probe, name, box):
    urls = partitions("buildings", "building", box)
    probe.query(name, f"""
        CREATE TEMP TABLE buildings AS
        SELECT id, bbox, geometry, height, num_floors, names.primary AS primary_name, class,
               list_distinct(list_transform(sources, lambda source: source.dataset)) AS source_datasets
        FROM {relation(urls)} WHERE {bbox_filter(box)}
    """, remote=True)


def buildings(probe):
    scan_buildings(probe, "buildings_bmr_scan", BMR)
    for name, box in [("bma", BMA), ("bmr", BMR), ("silom", SILOM)]:
        probe.query(f"buildings_{name}", f"""
            SELECT count(*) AS buildings, count(height) AS with_height,
                   count(num_floors) AS with_floors, count(height) FILTER (WHERE num_floors IS NOT NULL) AS with_both,
                   median(height) AS median_m, quantile_cont(height, 0.9) AS p90_m, max(height) AS max_m
            FROM buildings WHERE {bbox_filter(box)}
        """)
        if name != "silom":
            probe.query(f"building_sources_{name}", f"""
                WITH candidates AS (SELECT source_datasets FROM buildings WHERE {bbox_filter(box)}),
                datasets AS (
                    SELECT unnest(coalesce(nullif(source_datasets, []), ['(no dataset)'])) AS dataset FROM candidates
                )
                SELECT dataset, count(*) AS buildings FROM datasets GROUP BY dataset ORDER BY buildings DESC, dataset
            """)
    parquet = OUT / "bma_buildings.parquet"
    probe.query("export_bma_buildings", f"""
        COPY (SELECT id, geometry, height, num_floors FROM buildings WHERE {bbox_filter(BMA)})
        TO {sql_string(parquet)} (FORMAT PARQUET, COMPRESSION ZSTD)
    """)
    metadata = pq.read_metadata(parquet)
    geo = json.loads(metadata.metadata[b"geo"])
    assert geo["primary_column"] == "geometry"
    assert geo["columns"]["geometry"]["encoding"] == "WKB"
    assert metadata.num_rows == json.loads((probe.logs / "buildings_bma.json").read_text())["rows"][0]["buildings"]
    print(f"GeoParquet verified: {metadata.num_rows:,} rows, {parquet.stat().st_size:,} bytes", flush=True)
    export_silom(probe)


def export_silom(probe):
    geojson = OUT / "silom_buildings.geojson"
    probe.query("export_silom_buildings", f"""
        COPY (SELECT 'Feature' AS type, id, ST_AsGeoJSON(geometry)::JSON AS geometry,
                     struct_pack(id := id, height := height, num_floors := num_floors,
                                 names := struct_pack("primary" := primary_name), class := class,
                                 source_datasets := list_sort(source_datasets)) AS properties
              FROM buildings WHERE {bbox_filter(SILOM)} ORDER BY id)
        TO {sql_string(probe.logs / 'silom_features.json')} (FORMAT JSON, ARRAY true)
    """)
    features = json.loads((probe.logs / "silom_features.json").read_bytes())
    geojson.write_text(json.dumps(dict(type="FeatureCollection", features=features), ensure_ascii=False), encoding="utf-8")


def silom(probe):
    scan_buildings(probe, "buildings_silom_scan", SILOM)
    export_silom(probe)


def places(probe):
    urls = partitions("places", "place", BMA)
    probe.query("places_bma_scan", rf"""
        CREATE TEMP TABLE places AS
        SELECT id, names.primary AS primary_name,
               regexp_matches(names.primary, '\p{{Thai}}') AS thai_primary,
               coalesce(
                   nullif(trim(names.common['en']), ''),
                   list_transform(list_filter(map_entries(names.common), lambda entry:
                       lower(split_part(entry.key, '-', 1)) = 'en' AND nullif(trim(entry.value), '') IS NOT NULL),
                       lambda entry: entry.value)[1],
                   list_transform(list_filter(names.rules, lambda rule:
                       lower(split_part(rule.language, '-', 1)) = 'en' AND nullif(trim(rule.value), '') IS NOT NULL),
                       lambda rule: rule.value)[1]
               ) AS english_name,
               taxonomy.primary AS category, basic_category, confidence,
               coalesce(len(addresses), 0) > 0 AS has_address,
               coalesce(len(list_filter(addresses, lambda address: nullif(trim(address.freeform), '') IS NOT NULL)), 0) > 0
                   AS has_freeform_address,
               ST_X(geometry) AS lon, ST_Y(geometry) AS lat
        FROM {relation(urls)} WHERE {bbox_filter(BMA)}
    """, remote=True)
    probe.query("places_bma", """
        SELECT count(*) AS places, count(primary_name) AS with_primary,
               count(*) FILTER (WHERE thai_primary) AS thai_primary,
               count(english_name) AS with_tagged_english,
               count(english_name) FILTER (WHERE thai_primary) AS thai_with_tagged_english,
               count(*) FILTER (WHERE has_address) AS with_address,
               count(*) FILTER (WHERE has_freeform_address) AS with_freeform_address,
               count(confidence) AS with_confidence, min(confidence) AS confidence_min,
               quantile_cont(confidence, 0.1) AS confidence_p10, median(confidence) AS confidence_median,
               quantile_cont(confidence, 0.9) AS confidence_p90, max(confidence) AS confidence_max
        FROM places
    """)
    probe.query("places_top_categories", """
        SELECT category, count(*) AS places FROM places WHERE category IS NOT NULL
        GROUP BY category ORDER BY places DESC, category LIMIT 20
    """)
    probe.query("places_confidence", """
        SELECT (CASE WHEN confidence IS NULL THEN 'missing' WHEN confidence = 1 THEN '1.0'
                     ELSE printf('%.1f to <%.1f', floor(confidence::DOUBLE * 10) / 10,
                                                (floor(confidence::DOUBLE * 10) + 1) / 10) END) AS confidence_bin,
               count(*) AS places
        FROM places GROUP BY confidence_bin ORDER BY confidence_bin
    """)
    probe.query("export_bma_places", f"""
        COPY (SELECT id, primary_name, english_name, category, lon, lat FROM places
              ORDER BY md5(id), id LIMIT 50000)
        TO {sql_string(OUT / 'bma_places_sample.json')} (FORMAT JSON, ARRAY true)
    """)


def building_parts(probe):
    part_urls = partitions("buildings", "building_part", BMA)
    probe.query("building_parts_bma", f"""
        SELECT count(*) AS building_parts FROM {relation(part_urls)} WHERE {bbox_filter(BMA)}
    """, remote=True)


def addresses(probe):
    address_urls = partitions("addresses", "address", THAILAND_ENVELOPE)
    if address_urls:
        probe.query("addresses_thailand_and_bma", f"""
            SELECT count(*) AS in_thailand_envelope,
                   count(*) FILTER (WHERE country = 'TH') AS tagged_thailand,
                   count(*) FILTER (WHERE {bbox_filter(BMA)}) AS in_bma,
                   count(*) FILTER (WHERE {bbox_filter(BMA)} AND country = 'TH') AS tagged_thailand_in_bma
            FROM {relation(address_urls)} WHERE {bbox_filter(THAILAND_ENVELOPE)}
        """, remote=True)
    else:
        probe.query("addresses_thailand_and_bma", """
            SELECT 0 AS in_thailand_envelope, 0 AS tagged_thailand, 0 AS in_bma, 0 AS tagged_thailand_in_bma
        """)


def segments(probe):
    segment_urls = partitions("transportation", "segment", BMA)
    probe.query("segments_bma", f"""
        SELECT subtype, class, count(*) AS segments,
               count(*) FILTER (WHERE nullif(trim(names.primary), '') IS NOT NULL OR
                   len(list_filter(map_values(names.common), lambda label: nullif(trim(label), '') IS NOT NULL)) > 0 OR
                   len(list_filter(names.rules, lambda rule: nullif(trim(rule.value), '') IS NOT NULL)) > 0) AS named
        FROM {relation(segment_urls)} WHERE {bbox_filter(BMA)}
        GROUP BY GROUPING SETS ((subtype, class), ()) ORDER BY GROUPING(subtype) DESC, segments DESC, class
    """, remote=True)


def others(probe):
    building_parts(probe)
    addresses(probe)
    segments(probe)


if __name__ == "__main__":
    task = sys.argv[1]
    OUT.mkdir(exist_ok=True)
    tasks = {"buildings": buildings, "places": places, "others": others, "segments": segments, "silom": silom}
    log_groups = {"segments": "others", "silom": "buildings"}
    tasks[task](Probe(log_groups.get(task, task)))
