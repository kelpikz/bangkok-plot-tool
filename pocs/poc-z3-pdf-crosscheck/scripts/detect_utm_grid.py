"""Detect printed 2 km UTM grid ticks on the four inner neatlines of draft90_landuse.pdf."""
from __future__ import annotations

import json
import pathlib
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = 250_000_000

ROOT = pathlib.Path(__file__).resolve().parent.parent
IMG_PATH = ROOT / "data" / "pdf_full_400dpi.png"
OUT_PATH = ROOT / "data" / "utm_grid_ticks.json"


def find_ticks_1d(strip: np.ndarray, offset: int, min_frac: float = 0.6) -> list[float]:
    dark = (strip < 90).mean(axis=0 if strip.shape[0] < strip.shape[1] else 1)
    idx = np.where(dark > min_frac)[0] + offset
    if len(idx) == 0:
        return []
    groups = np.split(idx, np.where(np.diff(idx) > 3)[0] + 1)
    return [float(g.mean()) for g in groups if len(g) >= 2]


def fit_regular_grid(
    ticks: list[float],
    anchor_px: float,
    anchor_km: int,
    km_sign: int = 1,
    tol_px: float = 6.0,
) -> dict[int, float]:
    """Match a regular 2 km sequence of ticks by stepping outward from an anchor."""
    arr_t = np.array(ticks, dtype=float)
    # Estimate 2 km step from tick pairs separated by ~290..305 px
    diffs = np.diff(arr_t)
    step_est = float(np.median(diffs[(diffs > 288) & (diffs < 306)]))
    matched: dict[int, float] = {}
    # Seed nearest to anchor
    i0 = int(np.argmin(np.abs(arr_t - anchor_px)))
    if abs(arr_t[i0] - anchor_px) > tol_px:
        raise RuntimeError(f"Anchor {anchor_km} at {anchor_px} not found near {arr_t[i0]}")
    matched[anchor_km] = float(arr_t[i0])
    # Walk forward and backward in 2 km increments
    for direction in (1, -1):
        cur_km = anchor_km
        cur_px = matched[anchor_km]
        while True:
            nxt_km = cur_km + 2 * direction
            pred = cur_px + km_sign * direction * step_est
            best_i = int(np.argmin(np.abs(arr_t - pred)))
            if abs(arr_t[best_i] - pred) <= tol_px:
                matched[nxt_km] = float(arr_t[best_i])
                cur_km = nxt_km
                cur_px = matched[nxt_km]
            else:
                # Skip at most one missing tick (e.g. obscured by geographic tick)
                pred2 = cur_px + 2 * km_sign * direction * step_est
                best_i2 = int(np.argmin(np.abs(arr_t - pred2)))
                if abs(arr_t[best_i2] - pred2) <= tol_px:
                    matched[nxt_km + 2 * direction] = float(arr_t[best_i2])
                    cur_km = nxt_km + 2 * direction
                    cur_px = matched[cur_km]
                else:
                    break
    kms = np.array(sorted(matched.keys()), dtype=float)
    pxs = np.array([matched[int(k)] for k in kms], dtype=float)
    slope, intercept = np.polyfit(kms, pxs, 1)
    refined: dict[int, float] = {}
    for km in range(int(kms.min()) - 4, int(kms.max()) + 6, 2):
        pred = slope * km + intercept
        best_i = int(np.argmin(np.abs(arr_t - pred)))
        if abs(arr_t[best_i] - pred) <= 3.0:
            refined[km] = float(arr_t[best_i])
    return refined


def main() -> None:
    arr = np.asarray(Image.open(IMG_PATH).convert("L"))
    H, W = arr.shape
    print(f"Loaded {IMG_PATH}: {W}x{H}")

    # Inner neatline locations (from horizontal/vertical dark line scan):
    # Top neatline ~ y=915, ticks go outward upward (y=892..910)
    # Bot neatline ~ y=9074, ticks go outward downward (y=9079..9097)
    # Left neatline ~ x=293, ticks go outward leftward (x=270..288)
    # Right neatline ~ x=10973, ticks go outward rightward (x=10978..10996)
    top_raw = find_ticks_1d(arr[895:911, 300:10960], 300)
    bot_raw = find_ticks_1d(arr[9078:9094, 300:10960], 300)
    left_raw = find_ticks_1d(arr[920:9065, 274:290], 920)
    right_raw = find_ticks_1d(arr[920:9065, 10978:10994], 920)

    # From bottom_left_datum.png (0..3500 px) and top_ticks.png:
    # Let's identify anchor ticks near 644..660 and 1492..1520
    print("Top ticks near x=500..4500:", [round(t, 1) for t in top_raw if 500 <= t <= 4500])
    print("Bot ticks near x=500..4500:", [round(t, 1) for t in bot_raw if 500 <= t <= 4500])
    print("Left ticks near y=4000..9000:", [round(t, 1) for t in left_raw if 4000 <= t <= 9000])
    print("Right ticks near y=4000..9000:", [round(t, 1) for t in right_raw if 4000 <= t <= 9000])

    # Let's check bottom_left_datum.png:
    # bottom_left_datum.png is crop(0, 8600, 3500, 9356).
    # Wait: in bottom_left_datum.png, 642 is just right of the left edge (x~590), 46=646 (~1184), 48=648 (~1479), 50=650 (~1775)...
    # Notice 642 + 2 = 644 is hidden by 100°20'! Then 46=646 at ~1184, 48=648 at ~1479, 50=650 at ~1775, 52=652 at ~2072.5, 54=654 at ~2369.5, 56=656 at ~2666.0, 58=658 at ~2962.5!
    # Let's verify using 646 km E -> ~1184 px!
    # For Northing, in bottom_left_datum.png, 1492 000m.N. is near the bottom left (y~8776)!
    # Let's verify in left_ticks_central.png (crop 200, 4400, 500, 6200): 1520, 1518, 1516, 1514, 1512, 1510!
    top_e = fit_regular_grid(top_raw, 1184.0, 646, km_sign=1)
    bot_e = fit_regular_grid(bot_raw, 1184.0, 646, km_sign=1)
    left_n = fit_regular_grid(left_raw, 8776.0, 1492, km_sign=-1)
    right_n = fit_regular_grid(right_raw, 8776.0, 1492, km_sign=-1)

    print(f"Matched Easting ticks: top={len(top_e)} ({min(top_e)}..{max(top_e)}), bot={len(bot_e)} ({min(bot_e)}..{max(bot_e)})")
    print(f"Matched Northing ticks: left={len(left_n)} ({min(left_n)}..{max(left_n)}), right={len(right_n)} ({min(right_n)}..{max(right_n)})")

    # Compare top vs bot and left vs right alignment
    common_e = sorted(set(top_e) & set(bot_e))
    dx = [top_e[k] - bot_e[k] for k in common_e]
    common_n = sorted(set(left_n) & set(right_n))
    dy = [left_n[k] - right_n[k] for k in common_n]
    print(f"Top-Bot X diff (px): min={min(dx):.2f}, max={max(dx):.2f}, mean={np.mean(dx):.2f}")
    print(f"Left-Right Y diff (px): min={min(dy):.2f}, max={max(dy):.2f}, mean={np.mean(dy):.2f}")

    # Linear fit residuals across ALL matched Eastings and Northings
    for name, d in [("top_e", top_e), ("bot_e", bot_e), ("left_n", left_n), ("right_n", right_n)]:
        ks = np.array(sorted(d.keys()), dtype=float)
        ps = np.array([d[int(k)] for k in ks], dtype=float)
        m, b = np.polyfit(ks, ps, 1)
        res = ps - (m * ks + b)
        print(f"  {name:8s}: n={len(ks)}, slope={m:.4f} px/km ({abs(m)/2:.4f} px/km? no, {abs(m):.4f} px/km -> {1000/abs(m):.4f} m/px), rms_res={np.sqrt(np.mean(res**2)):.3f} px, max_res={np.max(np.abs(res)):.3f} px")

    OUT_PATH.write_text(
        json.dumps(
            {
                "image_size": [W, H],
                "neatline": {"top_y": 915.0, "bot_y": 9074.0, "left_x": 293.0, "right_x": 10973.0},
                "top_e": {str(k): v for k, v in sorted(top_e.items())},
                "bot_e": {str(k): v for k, v in sorted(bot_e.items())},
                "left_n": {str(k): v for k, v in sorted(left_n.items())},
                "right_n": {str(k): v for k, v in sorted(right_n.items())},
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"Saved {OUT_PATH}")


if __name__ == "__main__":
    main()
