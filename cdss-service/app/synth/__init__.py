"""Builds a whole synthetic study that matches a MediLink imaging_study row."""

from __future__ import annotations

import hashlib

import numpy as np
from scipy import ndimage as ndi

from . import phantoms
from .writer import write_series

MAX_SLICES = 160  # keeps demo uploads small; the real count is synced back to MediLink


def _rng(uid: str) -> np.random.Generator:
    return np.random.default_rng(int(hashlib.sha256(uid.encode()).hexdigest()[:12], 16))


def build_series(study_uid: str, series: dict, number: int, patient: dict) -> list[bytes]:
    """series: {series_uid, modality, body_part, description, num_instances}"""
    modality = (series.get("modality") or "CR").upper()
    body = (series.get("body_part") or ("CHEST" if modality in ("CR", "DX", "CT") else "HEAD")).upper()
    desc = series.get("description") or f"{modality} {body}"
    rng = _rng(series["series_uid"])
    n = max(1, min(int(series.get("num_instances") or 1), MAX_SLICES))
    common = dict(
        study_uid=study_uid,
        series_uid=series["series_uid"],
        series_number=number,
        modality=modality,
        body_part=body,
        description=desc,
        patient_id=patient.get("id", "ML-00000"),
        patient_name=patient.get("name", "SYNTHETIC^PATIENT"),
        patient_sex=patient.get("sex", "O"),
        accession=patient.get("accession", ""),
    )

    if modality == "CT":
        thick = 2.5 if n > 80 else 5.0
        slices = max(40, n)
        vol, _ = phantoms.ct_chest(rng, slices=slices, size=256, spacing=(thick, 1.4, 1.4), emphysema=rng.random() < 0.4)
        window = (-600, 1500) if "LUNG" in desc.upper() else (40, 400)
        return write_series(vol, spacing=(thick, 1.4, 1.4), window=window, **common)

    if modality == "MR":
        upper = desc.upper()
        weighting = "FLAIR" if "FLAIR" in upper else "T1" if "T1" in upper else "T2"
        # Same seed per study so the T2 / FLAIR / T1 series show the same anatomy and lesion.
        vol, _ = phantoms.mr_head(_rng(study_uid), slices=24, size=256, weighting=weighting)
        if "SAG" in upper:
            sag = np.flip(np.transpose(vol, (2, 0, 1)), axis=1)  # (x, z, y), superior at the top
            picks = np.linspace(70, 186, n).astype(int)
            sag = ndi.zoom(sag[picks], (1, 5.0 / 0.9 / 2, 1), order=1)  # rows of 1.8 mm
            gap_mm = (picks[-1] - picks[0]) / max(n - 1, 1) * 0.9
            return write_series(sag, spacing=(gap_mm, 1.8, 0.9), orientation="sagittal", **common)
        return write_series(vol[:n] if n < vol.shape[0] else vol, spacing=(5.0, 0.9, 0.9), **common)

    if modality in ("CR", "DX"):
        lateral = "LAT" in desc.upper()
        img = phantoms.radiograph(rng, body, size=1024, lateral=lateral)
        return write_series(img[None], spacing=(1.0, 0.35, 0.35), window=(2000, 3500), **common)

    if modality == "US":
        frames = phantoms.ultrasound(rng, frames=n)
        return write_series(frames, spacing=(1.0, 0.3, 0.3), **common)

    raise ValueError(f"Cannot synthesise modality {modality}")
