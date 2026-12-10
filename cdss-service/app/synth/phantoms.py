"""Synthetic test images (numeric phantoms). No patient data.

They exist so the PACS, viewer and CDSS can be shown end to end without real
scans; anatomy is simplified on purpose. Every function is seeded so the same
study UID always gives the same images.
"""

from __future__ import annotations

import numpy as np
from scipy import ndimage as ndi


def _grid(shape):
    return np.ogrid[tuple(slice(0, s) for s in shape)]


def _ellipsoid(shape, center, radii):
    zz, yy, xx = _grid(shape)
    return ((zz - center[0]) / radii[0]) ** 2 + ((yy - center[1]) / radii[1]) ** 2 + ((xx - center[2]) / radii[2]) ** 2 <= 1


def ct_chest(rng: np.random.Generator, slices: int = 120, size: int = 256, spacing=(2.5, 1.4, 1.4), nodule=True, emphysema=False):
    """HU volume (slices, size, size). Slice 0 is the most inferior."""
    shape = (slices, size, size)
    sz, sy, _ = spacing
    vol = np.full(shape, -1000, np.float32)
    c = size / 2
    zc = slices / 2
    # Trunk: fat rim around soft tissue (body is a long cylinder)
    zz, yy, xx = _grid(shape)
    trunk = ((yy - c) / (0.40 * size)) ** 2 + ((xx - c) / (0.46 * size)) ** 2 <= 1
    vol[trunk] = -100
    inner = ((yy - c) / (0.36 * size)) ** 2 + ((xx - c) / (0.42 * size)) ** 2 <= 1
    vol[inner] = 40
    # Lungs: two ellipsoids, taller than wide
    lung_r = (0.45 * slices, 0.26 * size, 0.17 * size)
    lungs = np.zeros(shape, bool)
    for side in (-1, 1):
        lungs |= _ellipsoid(shape, (zc + 0.05 * slices, c - 0.02 * size, c + side * 0.2 * size), lung_r)
    vol[lungs] = -860 + rng.normal(0, 15, lungs.sum())
    # Heart (lower-left of the chest, i.e. image right)
    heart = _ellipsoid(shape, (zc - 0.2 * slices, c + 0.06 * size, c + 0.05 * size), (0.22 * slices, 0.15 * size, 0.16 * size))
    vol[heart] = 45
    # Aorta and spine
    vol[_ellipsoid(shape, (zc, c + 0.12 * size, c + 0.05 * size), (slices, 0.035 * size, 0.035 * size))] = 50
    spine = _ellipsoid(shape, (zc, c + 0.3 * size, c), (slices, 0.06 * size, 0.06 * size))
    vol[spine] = 650
    vol[_ellipsoid(shape, (zc, c + 0.3 * size, c), (slices, 0.035 * size, 0.035 * size))] = 250  # marrow
    # Ribs every ~2.5 cm
    ring = trunk & ~(((yy - c) / (0.37 * size)) ** 2 + ((xx - c) / (0.43 * size)) ** 2 <= 1)
    for z0 in np.arange(8, slices, max(int(25 / sz), 2)):
        vol[int(z0) : int(z0) + max(1, int(6 / sz))][ring[int(z0) : int(z0) + max(1, int(6 / sz))]] = 700
    # Pulmonary vessels: thin random tubes inside the lungs
    vessels = np.zeros(shape, np.float32)
    for _ in range(60):
        z = rng.integers(0, slices)
        y, x = rng.integers(int(0.3 * size), int(0.7 * size), 2)
        vessels[z, y, x] = 1
    vessels = ndi.gaussian_filter(ndi.binary_dilation(vessels > 0, iterations=1).astype(np.float32), (4, 0.8, 0.8)) > 0.05
    vol[vessels & lungs] = 30

    if emphysema:
        noise = ndi.gaussian_filter(rng.random(shape).astype(np.float32), 3)
        blobs = (noise - noise.mean()) / (noise.std() + 1e-6) > 1.4  # about 8 % of the lung
        vol[blobs & lungs] = -975

    nodule_info = None
    if nodule:
        diameter_mm = float(rng.uniform(7, 14))
        idx = np.argwhere(lungs[slices // 3 : 2 * slices // 3, :, :])
        z, y, x = idx[rng.integers(0, len(idx))]
        z += slices // 3
        radii = (diameter_mm / 2 / sz, diameter_mm / 2 / sy, diameter_mm / 2 / sy)
        ball = _ellipsoid(shape, (z, y, x), radii)
        vol[ball & lungs] = 40
        nodule_info = {"slice": int(z), "row": int(y), "col": int(x), "diameter_mm": round(diameter_mm, 1)}

    vol += rng.normal(0, 12, shape).astype(np.float32)  # CT noise
    vol[~trunk] = -1000 + rng.normal(0, 5, (~trunk).sum())
    return np.clip(vol, -1024, 3071), nodule_info


def mr_head(rng: np.random.Generator, slices: int = 24, size: int = 256, weighting: str = "T2", lesion=True):
    """Signal intensity volume (arbitrary units) for an axial head MR."""
    shape = (slices, size, size)
    c, zc = size / 2, slices / 2
    vol = np.zeros(shape, np.float32)
    scalp = _ellipsoid(shape, (zc, c, c), (slices * 0.75, 0.42 * size, 0.36 * size))
    brain = _ellipsoid(shape, (zc, c, c), (slices * 0.7, 0.37 * size, 0.31 * size))
    wm = _ellipsoid(shape, (zc, c, c), (slices * 0.55, 0.28 * size, 0.23 * size))
    vents = np.zeros(shape, bool)
    for side in (-1, 1):
        vents |= _ellipsoid(shape, (zc, c - 0.03 * size, c + side * 0.05 * size), (slices * 0.25, 0.1 * size, 0.025 * size))

    t = {"T2": (350, 700, 520, 1500), "FLAIR": (300, 600, 480, 120), "T1": (600, 450, 650, 200)}[weighting]
    scalp_v, gm_v, wm_v, csf_v = t
    vol[scalp] = scalp_v
    vol[brain] = gm_v
    vol[wm] = wm_v
    vol[vents] = csf_v
    lesion_info = None
    if lesion and weighting in ("T2", "FLAIR"):
        z = int(zc + rng.integers(-3, 4))
        y, x = int(c + rng.integers(-25, 25)), int(c + rng.choice([-1, 1]) * rng.integers(30, 50))
        r = float(rng.uniform(9, 14))
        vol[_ellipsoid(shape, (z, y, x), (r / 5.0, r, r)) & brain] = 1400 if weighting == "FLAIR" else 1350
        lesion_info = {"slice": z, "row": y, "col": x}
    vol = ndi.gaussian_filter(vol, (0.3, 1.0, 1.0))
    vol += rng.rayleigh(18, shape).astype(np.float32)
    return np.clip(vol, 0, 4095), lesion_info


def radiograph(rng: np.random.Generator, body_part: str = "CHEST", size: int = 1024, lateral=False):
    """Projection radiograph in raw detector values 0-4095 (bone bright)."""
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    img = np.full((size, size), 300, np.float32)
    if body_part.upper() == "CHEST":
        body = ((yy - 0.55) / 0.48) ** 2 + ((xx - 0.5) / (0.30 if lateral else 0.44)) ** 2 <= 1
        img[body] = 1900
        for side in ((0,) if lateral else (-1, 1)):
            lung = ((yy - 0.5) / 0.32) ** 2 + ((xx - 0.5 - side * 0.17) / (0.2 if lateral else 0.13)) ** 2 <= 1
            img[lung] = 700
        heart = ((yy - 0.65) / 0.14) ** 2 + ((xx - 0.55) / 0.13) ** 2 <= 1
        img[heart] = 2100
        if not lateral:
            img[(np.abs(xx - 0.5) < 0.022) & (yy > 0.1)] = 3000  # spine
            for i in range(10):
                y0 = 0.2 + i * 0.055
                rib = np.abs(yy - (y0 + 0.48 * (xx - 0.5) ** 2)) < 0.008
                img[rib & (np.abs(xx - 0.5) > 0.03) & (np.abs(xx - 0.5) < 0.4)] += 700
            # Right lower-zone opacity (pneumonia-like)
            if rng.random() < 0.7:
                opac = ndi.gaussian_filter((((yy - 0.66) / 0.07) ** 2 + ((xx - 0.35) / 0.06) ** 2 <= 1).astype(np.float32), 18)
                img += opac * 1100
    else:  # knee
        femur = (np.abs(xx - 0.5) < 0.1) & (yy < 0.48)
        tibia = (np.abs(xx - 0.5) < 0.09) & (yy > 0.52)
        soft = np.abs(xx - 0.5) < 0.22
        img[soft] = 1300
        img[femur | tibia] = 3100
        img[(((yy - 0.46) / 0.05) ** 2 + ((xx - 0.5) / 0.14) ** 2 <= 1)] = 3100  # condyles
        img[(np.abs(yy - 0.53) < 0.02) & (np.abs(xx - 0.5) < 0.14)] = 3000  # plateau
    img = ndi.gaussian_filter(img, 2)
    img += rng.normal(0, 25, img.shape)
    return np.clip(img, 0, 4095)


def ultrasound(rng: np.random.Generator, frames: int = 38, size: int = 256):
    """B-mode-like speckle frames with a liver-like region and a dark gallbladder."""
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    sector = (np.abs(xx - 0.5) < (yy * 0.55)) & (yy > 0.05) & (yy < 0.95)
    out = np.zeros((frames, size, size), np.float32)
    for f in range(frames):
        base = np.where(sector, 90, 0).astype(np.float32)
        gb = (((yy - 0.55 - 0.01 * np.sin(f / 4)) / 0.08) ** 2 + ((xx - 0.45) / 0.12) ** 2 <= 1)
        base[gb & sector] = 10
        speckle = rng.rayleigh(1.0, (size, size)).astype(np.float32)
        out[f] = np.clip(ndi.gaussian_filter(base * speckle, 0.7), 0, 255)
    return out
