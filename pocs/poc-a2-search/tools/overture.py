"""Export the Bangkok bounding box from the November Overture release."""

import json
import sys
import time
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data" / "source"
PROBE = ROOT.parent / "data-probe"
WEST, SOUTH, EAST, NORTH = 100.3279, 13.4939, 100.9385, 13.9551


def quote(value):
    return "'" + str(value).replace("\\", "/").replace("'", "''") + "'"


def shard(path):
    return quote(json.loads(path.read_bytes())["assets"]["aws"]["href"])


def language(code):
    return f"""coalesce(nullif(trim(names.common['{code}']), ''),
        list_transform(list_filter(map_entries(names.common), lambda entry:
            lower(split_part(entry.key, '-', 1)) = '{code}' AND entry.key NOT LIKE '%Latn%'),
            lambda entry: nullif(trim(entry.value), ''))[1],
        list_transform(list_filter(names.rules, lambda rule:
            lower(split_part(rule.language, '-', 1)) = '{code}' AND rule.language NOT LIKE '%Latn%'),
            lambda rule: nullif(trim(rule.value), ''))[1])"""


def main():
    extensions = PROBE / "data/overture/extensions"
    db = duckdb.connect(config={"extension_directory": str(extensions), "threads": 4})
    db.execute("LOAD httpfs; LOAD spatial; SET enable_http_metadata_cache=true")
    box = f"bbox.xmin BETWEEN {WEST} AND {EAST} AND bbox.ymin BETWEEN {SOUTH} AND {NORTH}"
    names = f"names.primary AS name, {language('en')} AS en, {language('th')} AS th"
    if sys.argv[1] == "places":
        url = shard(PROBE / "data/overture/stac/places/place/00012.json")
        query = f"""
            SELECT id, {names}, taxonomy.primary AS kind, basic_category,
                   confidence, ST_X(geometry) AS lon, ST_Y(geometry) AS lat,
                   list_sort(list_distinct(list_transform(sources, lambda s: s.dataset))) AS datasets
            FROM read_parquet({url})
            WHERE {box}
            ORDER BY id
        """
    else:
        url = shard(SOURCE / "divisions-item.json")
        query = f"""
            SELECT id, {names}, names.common AS common, subtype, hierarchies,
                   wikidata, ST_X(geometry) AS lon, ST_Y(geometry) AS lat,
                   list_sort(list_distinct(list_transform(sources, lambda s: s.dataset))) AS datasets
            FROM read_parquet({url})
            WHERE {box} AND country = 'TH'
            ORDER BY id
        """
    started = time.perf_counter()
    target = quote(SOURCE / f"{sys.argv[1]}.jsonl")
    rows = db.execute(f"COPY ({query}) TO {target} (FORMAT JSON)").fetchone()[0]
    print(f"{sys.argv[1]}: {rows:,} rows in {time.perf_counter() - started:.2f} s")


if __name__ == "__main__":
    main()
