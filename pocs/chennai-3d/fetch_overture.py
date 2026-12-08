"""Cache the Overture building rows that intersect this sample's bounding box."""

import json
import subprocess
from pathlib import Path

import duckdb


ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
RELEASE = "2026-11-18.0"
BOUNDS = (80.2702, 13.0762, 80.2862, 13.0910)
COLLECTION = f"https://stac.overturemaps.org/{RELEASE}/buildings/building/collection.json"


def get_json(url):
    return json.loads(subprocess.check_output(["curl.exe", "-fsSL", "--max-time", "40", url]))


def main():
    DATA.mkdir(exist_ok=True)
    collection_file = DATA / "overture-collection.json"
    collection = json.loads(collection_file.read_bytes()) if collection_file.exists() else get_json(COLLECTION)
    items = [link for link in collection["links"] if link["rel"] == "item"]
    extents = collection["extent"]["spatial"]["bbox"]
    west, south, east, north = BOUNDS
    assert len(items) + 1 == len(extents)
    # The collection's first extent is global, followed by per-shard extents in item order.
    assert [link["href"] for link in items] == sorted(link["href"] for link in items)
    assets = []
    for link, extent in zip(items, extents[1:], strict=True):
        x1, y1, x2, y2 = extent
        if x1 <= east and x2 >= west and y1 <= north and y2 >= south:
            item = get_json(link["href"])
            assert item["bbox"] == extent
            assets.append(item["assets"]["aws"]["href"])

    assert assets, "No Overture shards intersect Chennai"
    extension_dir = ROOT.parent / "data-probe" / "data" / "overture" / "extensions"
    config = {"extension_directory": str(extension_dir)} if extension_dir.is_dir() else {}
    con = duckdb.connect(config=config)
    for extension in ("httpfs", "spatial"):
        try:
            con.load_extension(extension)
        except duckdb.Error:
            con.install_extension(extension)
            con.load_extension(extension)
    con.execute("SET s3_region='us-west-2'")
    con.execute("SET http_timeout=45")
    rows = con.execute("""
        SELECT id, ST_AsGeoJSON(geometry), height, num_floors, names.primary, class,
               list_sort(list_distinct(list_transform(sources, lambda source: source.dataset)))
        FROM read_parquet(?)
        WHERE bbox.xmin <= ? AND bbox.ymin <= ? AND bbox.xmax >= ? AND bbox.ymax >= ?
        ORDER BY id
        """, [assets, east, north, west, south]).fetchall()
    features = [
        {"type": "Feature", "geometry": json.loads(geometry), "properties": {
            "id": identifier, "height": height, "floors": floors, "name": name,
            "class": category, "datasets": datasets,
        }}
        for identifier, geometry, height, floors, name, category, datasets in rows
    ]
    output = {"release": RELEASE, "type": "FeatureCollection", "features": features}
    (DATA / "overture.geojson").write_text(json.dumps(output, separators=(",", ":")), encoding="utf-8")
    print(f"Cached {len(features):,} Overture buildings from {len(assets)} shards")


if __name__ == "__main__":
    main()
