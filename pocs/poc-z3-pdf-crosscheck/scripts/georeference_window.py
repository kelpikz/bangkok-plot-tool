"""Georeference a central Bangkok window from printed 2 km UTM grid intersections (EPSG:32647).

Uses numpy affine (and checks 2nd-order polynomial) least-squares fit because GDAL CLI is not installed.
Run: python -I georeference_window.py
"""
from __future__ import annotations

import json
import pathlib
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = 250_000_000

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
TICKS_PATH = DATA_DIR / "utm_grid_ticks.json"
IMG_PATH = DATA_DIR / "pdf_full_400dpi.png"

# Central Bangkok window covering Silom, Sathorn, Lumpini, Siam, Asok, Khlong Toei
WIN_EMIN, WIN_NMIN, WIN_EMAX, WIN_NMAX = 664000.0, 1516000.0, 670000.0, 1522000.0
# Output pixel size in metres (exact native ~6.7419 m/px -> choose 5.0 m/px or native; let's check both)
OUT_RES_M = 5.0


def line_intersection(
    x1: float, y1: float, x2: float, y2: float,
    x3: float, y3: float, x4: float, y4: float,
) -> tuple[float, float]:
    denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
    px = ((x1 * y2 - y1 * x2) * (x3 - x4) - (x1 - x2) * (x3 * y4 - y3 * x4)) / denom
    py = ((x1 * y2 - y1 * x2) * (y3 - y4) - (y1 - y2) * (x3 * y4 - y3 * x4)) / denom
    return px, py


def build_gcps(ticks: dict, e_kms: list[int], n_kms: list[int]) -> list[dict]:
    nl = ticks["neatline"]
    gcps = []
    for ek in e_kms:
        tx = ticks["top_e"][str(ek)]
        bx = ticks["bot_e"][str(ek)]
        for nk in n_kms:
            ly = ticks["left_n"][str(nk)]
            ry = ticks["right_n"][str(nk)]
            px, py = line_intersection(
                tx, nl["top_y"], bx, nl["bot_y"],
                nl["left_x"], ly, nl["right_x"], ry,
            )
            gcps.append({"e_m": ek * 1000.0, "n_m": nk * 1000.0, "px": px, "py": py})
    return gcps


def fit_affine(src_xy: np.ndarray, dst_xy: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Fit dst = A @ [x, y, 1]^T; returns (coef 3x2, residuals Nx2)."""
    A = np.column_stack([src_xy, np.ones(len(src_xy))])
    coef, _, _, _ = np.linalg.lstsq(A, dst_xy, rcond=None)
    pred = A @ coef
    return coef, dst_xy - pred


def fit_poly2(src_xy: np.ndarray, dst_xy: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    x = (src_xy[:, 0] - src_xy[:, 0].mean()) / 1000.0
    y = (src_xy[:, 1] - src_xy[:, 1].mean()) / 1000.0
    A = np.column_stack([np.ones_like(x), x, y, x * x, x * y, y * y])
    coef, _, _, _ = np.linalg.lstsq(A, dst_xy, rcond=None)
    pred = A @ coef
    return coef, dst_xy - pred


def rms_stats(res: np.ndarray) -> dict[str, float]:
    d = np.hypot(res[:, 0], res[:, 1])
    return {
        "rms_x": float(np.sqrt(np.mean(res[:, 0] ** 2))),
        "rms_y": float(np.sqrt(np.mean(res[:, 1] ** 2))),
        "rms_2d": float(np.sqrt(np.mean(d ** 2))),
        "max_2d": float(np.max(d)),
    }


def main() -> None:
    ticks = json.loads(TICKS_PATH.read_text(encoding="utf-8"))

    # 16 grid intersections directly bounding/crossing the Silom/Sathorn/Asok window
    win_e = [664, 666, 668, 670]
    win_n = [1516, 1518, 1520, 1522]
    gcps_win = build_gcps(ticks, win_e, win_n)

    # Extended 25 grid intersections (664..672 E x 1514..1522 N)
    ext_e = [664, 666, 668, 670, 672]
    ext_n = [1514, 1516, 1518, 1520, 1522]
    gcps_ext = build_gcps(ticks, ext_e, ext_n)

    # Full sheet check (excluding 662 where 100°30' tick overlapped on top border)
    all_e = [int(k) for k in sorted(set(ticks["top_e"]) & set(ticks["bot_e"]), key=int) if int(k) != 662]
    all_n = [int(k) for k in sorted(set(ticks["left_n"]) & set(ticks["right_n"]), key=int)]
    gcps_all = build_gcps(ticks, all_e, all_n)

    for label, gcps in [("window_16", gcps_win), ("extended_25", gcps_ext), (f"citywide_{len(gcps_all)}", gcps_all)]:
        pxpy = np.array([[g["px"], g["py"]] for g in gcps])
        en = np.array([[g["e_m"], g["n_m"]] for g in gcps])
        coef_aff, res_aff = fit_affine(pxpy, en)
        _, res_p2 = fit_poly2(pxpy, en)
        s_aff = rms_stats(res_aff)
        s_p2 = rms_stats(res_p2)
        print(f"{label}: affine RMS 2D = {s_aff['rms_2d']:.2f} m (E={s_aff['rms_x']:.2f}, N={s_aff['rms_y']:.2f}, max={s_aff['max_2d']:.2f})")
        print(f"{label}: poly2  RMS 2D = {s_p2['rms_2d']:.2f} m (max={s_p2['max_2d']:.2f})")

    # Fit final affine on window_16 (pixel <-> UTM)
    pxpy_w = np.array([[g["px"], g["py"]] for g in gcps_win])
    en_w = np.array([[g["e_m"], g["n_m"]] for g in gcps_win])
    coef_px2en, res_px2en = fit_affine(pxpy_w, en_w)
    coef_en2px, _ = fit_affine(en_w, pxpy_w)

    # Also evaluate window affine against extended_25 as out-of-sample check
    pxpy_ext = np.array([[g["px"], g["py"]] for g in gcps_ext])
    en_ext = np.array([[g["e_m"], g["n_m"]] for g in gcps_ext])
    A_ext = np.column_stack([pxpy_ext, np.ones(len(pxpy_ext))])
    res_ext_oos = en_ext - A_ext @ coef_px2en
    s_oos = rms_stats(res_ext_oos)
    print(f"window_16 affine evaluated on extended_25: RMS 2D = {s_oos['rms_2d']:.2f} m (max={s_oos['max_2d']:.2f})")

    # Print affine scale and rotation
    sx = np.hypot(coef_px2en[0, 0], coef_px2en[0, 1])
    sy = np.hypot(coef_px2en[1, 0], coef_px2en[1, 1])
    rot_deg = np.degrees(np.arctan2(coef_px2en[0, 1], coef_px2en[0, 0]))
    print(f"Native scale: sx={sx:.4f} m/px, sy={sy:.4f} m/px, rotation={rot_deg:.5f} deg")

    # Warp central Bangkok window to north-up grid at OUT_RES_M (5.0 m/px -> 1200 x 1200)
    out_w = int(round((WIN_EMAX - WIN_EMIN) / OUT_RES_M))
    out_h = int(round((WIN_NMAX - WIN_NMIN) / OUT_RES_M))

    # Exact numpy bilinear resampling in pixel-center coordinates:
    # Output pixel (col, row) has center E = WIN_EMIN + (col + 0.5)*OUT_RES_M, N = WIN_NMAX - (row + 0.5)*OUT_RES_M.
    # Source pixel index k has center at k.0 (matching np.mean(idx) in detect_utm_grid.py).
    cols = np.arange(out_w, dtype=np.float64)
    rows = np.arange(out_h, dtype=np.float64)
    e_grid = WIN_EMIN + (cols + 0.5) * OUT_RES_M
    n_grid = WIN_NMAX - (rows + 0.5) * OUT_RES_M
    EE, NN = np.meshgrid(e_grid, n_grid)
    ones = np.ones_like(EE)
    px_map = coef_en2px[0, 0] * EE + coef_en2px[1, 0] * NN + coef_en2px[2, 0] * ones
    py_map = coef_en2px[0, 1] * EE + coef_en2px[1, 1] * NN + coef_en2px[2, 1] * ones

    src_arr = np.asarray(Image.open(IMG_PATH).convert("RGB"), dtype=np.float32)
    x0 = np.floor(px_map).astype(np.int32)
    y0 = np.floor(py_map).astype(np.int32)
    wx = (px_map - x0)[..., None]
    wy = (py_map - y0)[..., None]
    x1 = np.clip(x0 + 1, 0, src_arr.shape[1] - 1)
    y1 = np.clip(y0 + 1, 0, src_arr.shape[0] - 1)
    x0 = np.clip(x0, 0, src_arr.shape[1] - 1)
    y0 = np.clip(y0, 0, src_arr.shape[0] - 1)
    warped_arr = (
        src_arr[y0, x0] * (1.0 - wx) * (1.0 - wy)
        + src_arr[y0, x1] * wx * (1.0 - wy)
        + src_arr[y1, x0] * (1.0 - wx) * wy
        + src_arr[y1, x1] * wx * wy
    )
    warped = Image.fromarray(np.clip(np.rint(warped_arr), 0, 255).astype(np.uint8), mode="RGB")
    warped_path = DATA_DIR / "central_bkk_georef.png"
    warped.save(warped_path)
    print(f"Saved georeferenced window: {warped_path} ({out_w}x{out_h}, {OUT_RES_M} m/px)")

    meta = {
        "crs": "EPSG:32647",
        "window_utm": [WIN_EMIN, WIN_NMIN, WIN_EMAX, WIN_NMAX],
        "out_size": [out_w, out_h],
        "out_res_m": OUT_RES_M,
        "native_m_per_px": [float(sx), float(sy)],
        "rotation_deg": float(rot_deg),
        "gcp_count_window": len(gcps_win),
        "gcps_window": gcps_win,
        "rms_window_m": rms_stats(res_px2en),
        "rms_extended25_m": s_oos,
        "affine_px2en": coef_px2en.tolist(),
        "affine_en2px": coef_en2px.tolist(),
    }
    meta_path = DATA_DIR / "georef_meta.json"
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"Saved metadata: {meta_path}")


if __name__ == "__main__":
    main()
