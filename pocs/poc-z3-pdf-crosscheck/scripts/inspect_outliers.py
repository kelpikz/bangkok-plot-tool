"""Inspect the largest boundary offset outliers between vector polygons and the georeferenced PDF."""
from __future__ import annotations

import json
import pathlib
import sys
import numpy as np
from PIL import Image
from shapely import STRtree, make_valid
from shapely.geometry import Point, box, shape
from shapely.ops import unary_union

sys.stdout.reconfigure(encoding="utf-8")
ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

sys.path.insert(0, str(ROOT / "scripts"))
import analyze_crosscheck as ac


def main() -> None:
    meta = json.loads((DATA_DIR / "georef_meta.json").read_text(encoding="utf-8"))
    emin, nmin, emax, nmax = meta["window_utm"]
    res_m = float(meta["out_res_m"])
    win_box = box(emin, nmin, emax, nmax)
    interior = box(emin + 15, nmin + 15, emax - 15, nmax - 15)

    rgb = np.asarray(Image.open(DATA_DIR / "central_bkk_georef.png").convert("RGB"))
    _, clean = ac.classify_pdf_pixels(rgb)
    edge_pts = [Point(float(x), float(y)) for x, y in ac.extract_raster_edge_points(clean, emin, nmax, res_m)]
    tree = STRtree(edge_pts)

    fc = json.loads((DATA_DIR / "draft90_landuse_32647.geojson").read_text(encoding="utf-8"))
    by_cls: dict[str, list] = {}
    win_feats = []
    for f in fc["features"]:
        g = make_valid(shape(f["geometry"]))
        if g.intersects(win_box):
            gi = g.intersection(win_box)
            p = f["properties"]
            win_feats.append((p["FID"], p["GROUP_BLOC"], p.get("BLOCK_CODE") or "", gi))
            c = ac.GROUP_TO_CLASS.get(p["GROUP_BLOC"], "WHITE")
            if c != "WHITE":
                by_cls.setdefault(c, []).append(gi)

    bnds = unary_union([ac.extract_boundary(unary_union(gs)) for gs in by_cls.values()]).intersection(interior)
    pts = ac.sample_lines(bnds, 25.0)
    ds = sorted(
        [(pt.distance(edge_pts[int(tree.nearest(pt))]), pt.x, pt.y) for pt in pts],
        reverse=True,
    )
    print(f"Total boundary sample pts: {len(ds)}, count > 100 m: {sum(1 for d, _, _ in ds if d > 100)}")
    # Group outliers spatially (round to 200 m grid)
    seen_cells = set()
    for d, x, y in ds:
        if d < 80:
            break
        cell = (round(x / 200), round(y / 200))
        if cell in seen_cells:
            continue
        seen_cells.add(cell)
        pt = Point(x, y)
        near = [(fid, gb, blk, round(g.distance(pt), 1), round(g.area, 0)) for fid, gb, blk, g in win_feats if g.distance(pt) < 40]
        print(f"Outlier d={d:.1f}m at ({x:.0f},{y:.0f}): near={near}")

    # Zoom around (668444, 1520000)
    im = Image.open(DATA_DIR / "central_bkk_georef.png")
    im.crop((780, 320, 1020, 520)).save(DATA_DIR / "inspect" / "outlier_668444_pdf.png")
    ov = Image.open(ROOT / "overlay.png")
    ov.crop((780, 320, 1020, 520)).save(DATA_DIR / "inspect" / "outlier_668444_ov.png")


if __name__ == "__main__":
    main()
