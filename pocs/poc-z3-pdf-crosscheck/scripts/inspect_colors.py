"""Inspect PDF legend RGBs and sample PDF RGB inside each central Bangkok vector polygon."""
from __future__ import annotations

import json
import pathlib
import sys
import numpy as np
from PIL import Image
from shapely import make_valid
from shapely.geometry import box, shape

sys.stdout.reconfigure(encoding="utf-8")
Image.MAX_IMAGE_PIXELS = 250_000_000

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

WIN = box(664000, 1516000, 670000, 1522000)


def en2rc(e: float, n: float) -> tuple[int, int]:
    r = int(round((1522000.0 - n) / 5.0 - 0.5))
    c = int(round((e - 664000.0) / 5.0 - 0.5))
    return r, c


def main() -> None:
    im = np.asarray(Image.open(DATA_DIR / "central_bkk_georef.png").convert("RGB"))
    fc = json.loads((DATA_DIR / "draft90_landuse_32647.geojson").read_text(encoding="utf-8"))

    # Zoom inspect crop around Wireless / Ploenchit / Asok (666800..669800, 1518000..1520500)
    r0, c0 = en2rc(666800, 1520500)
    r1, c1 = en2rc(669800, 1518000)
    Image.fromarray(im[r0:r1, c0:c1]).save(DATA_DIR / "inspect" / "wireless_asok_zoom.png")

    # Also inspect legend swatch pixel colors from pdf_full_400dpi.png (legend crop was 11000..13245, 600..4200)
    full_im = np.asarray(Image.open(DATA_DIR / "pdf_full_400dpi.png").convert("RGB"))
    # Swatches in legend.png sit around x=11700..11950, y=2200..3600; find saturated horizontal bands
    leg = full_im[2100:3600, 11700:11950]
    sat = leg.max(axis=2).astype(int) - leg.min(axis=2).astype(int)
    print("Legend saturated rows check (samples):")
    for row_rel in range(0, leg.shape[0], 20):
        row_sat = sat[row_rel]
        if (row_sat > 50).sum() > 100:
            cols_s = leg[row_rel, row_sat > 50]
            med = np.median(cols_s, axis=0).astype(int).tolist()
            print(f"  y={2100 + row_rel}: rgb={med}")

    print("\nVector polygons (area >= 0.5 ha) in window [664..670, 1516..1522]:")
    for f in fc["features"]:
        p = f["properties"]
        gb = p.get("GROUP_BLOC")
        if gb in ("ถนน", "น้ำ", "ถนนเดิมขยาย", "ถนนโครงการ", "ทางรถไฟ"):
            continue
        g = make_valid(shape(f["geometry"]))
        if not g.intersects(WIN):
            continue
        gi = g.intersection(WIN)
        if gi.area < 5000:
            continue
        rp = gi.representative_point()
        r, c = en2rc(rp.x, rp.y)
        patch = im[max(0, r - 6):min(1200, r + 7), max(0, c - 6):min(1200, c + 7)]
        flat = patch.reshape(-1, 3)
        non_dark = flat[flat.min(axis=1) > 45]
        if len(non_dark) == 0:
            non_dark = flat
        med = np.median(non_dark, axis=0).astype(int).tolist()
        print(
            f"  FID={p.get('FID'):4d} {gb:5s} {str(p.get('BLOCK_CODE')):8s}"
            f" area={gi.area/1e4:6.2f}ha rep=({rp.x:.0f},{rp.y:.0f}) rgb={med}"
        )


if __name__ == "__main__":
    main()
