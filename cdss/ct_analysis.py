"""Guideline-based analysis of chest CT volumes.

Two published, explainable rules are applied to the Hounsfield-unit volume:

1. Emphysema index (LAA%-950): the share of lung voxels below -950 HU.
   A value of 5% or more is the threshold commonly used to call an
   emphysema pattern on inspiratory CT (e.g. COPDGene, Fleischner Society
   statement on CT emphysema).
2. Lung nodule candidates: compact solid structures inside the lungs,
   measured as average diameter and mapped to the Fleischner Society 2017
   recommendations for incidental solid pulmonary nodules.

The output is decision support for the radiologist, never a diagnosis.
"""

from typing import Any

import numpy as np
from scipy import ndimage

EMPHYSEMA_HU = -950
EMPHYSEMA_THRESHOLD_PCT = 5.0
LUNG_HU = -400
NODULE_HU = -300
MIN_NODULE_MM = 3.0
MAX_NODULE_MM = 30.0


def build_volume(datasets: list[Any]) -> tuple[np.ndarray, tuple[float, float, float], list[Any]]:
    """Sort one series' slices and return (HU volume [z, y, x], spacing (z, y, x) in mm, sorted datasets)."""
    slices = [ds for ds in datasets if hasattr(ds, "PixelData")]
    if not slices:
        raise ValueError("The series has no image pixel data.")

    def position(ds):
        ipp = getattr(ds, "ImagePositionPatient", None)
        if ipp is not None and len(ipp) == 3:
            return float(ipp[2])
        return float(getattr(ds, "InstanceNumber", 0) or 0)

    slices.sort(key=position)
    shape = (int(slices[0].Rows), int(slices[0].Columns))
    slices = [ds for ds in slices if (int(ds.Rows), int(ds.Columns)) == shape]

    volume = np.empty((len(slices), *shape), dtype=np.float32)
    for index, ds in enumerate(slices):
        slope = float(getattr(ds, "RescaleSlope", 1) or 1)
        intercept = float(getattr(ds, "RescaleIntercept", 0) or 0)
        volume[index] = ds.pixel_array.astype(np.float32) * slope + intercept

    pixel = [float(v) for v in getattr(slices[0], "PixelSpacing", [1, 1])]
    if len(slices) > 1:
        gaps = np.diff([position(ds) for ds in slices])
        dz = float(np.median(np.abs(gaps))) or float(getattr(slices[0], "SliceThickness", 1) or 1)
    else:
        dz = float(getattr(slices[0], "SliceThickness", 1) or 1)
    return volume, (dz, pixel[0], pixel[1]), slices


def _largest_components(mask: np.ndarray, keep: int) -> np.ndarray:
    labels, count = ndimage.label(mask)
    if count == 0:
        return mask
    sizes = ndimage.sum(mask, labels, range(1, count + 1))
    order = np.argsort(sizes)[::-1][:keep]
    return np.isin(labels, order + 1)


def segment_lungs(volume: np.ndarray, voxel_ml: float) -> tuple[np.ndarray, np.ndarray]:
    """Return (lung parenchyma mask, filled lung mask that also covers nodules and vessels)."""
    body = volume > -500
    body = np.stack([ndimage.binary_fill_holes(s) for s in body])
    body = _largest_components(body, 1)

    air_inside = (volume < LUNG_HU) & body
    air_inside = ndimage.binary_opening(air_inside, iterations=1)
    labels, count = ndimage.label(air_inside)
    if count == 0:
        return air_inside, air_inside
    sizes = ndimage.sum(air_inside, labels, range(1, count + 1)) * voxel_ml
    keep = [i + 1 for i, ml in enumerate(sizes) if ml >= 50]  # drop bowel gas and small airways
    lungs = np.isin(labels, keep)

    filled = np.stack([ndimage.binary_fill_holes(s) for s in lungs])
    filled = ndimage.binary_closing(filled, iterations=2) & body
    return lungs, filled


def fleischner(diameter_mm: float, multiple: bool) -> str:
    """Fleischner Society 2017, solid nodules, low-risk patient."""
    if diameter_mm < 6:
        return "No routine follow-up required (Fleischner 2017, solid nodule < 6 mm)."
    if diameter_mm <= 8:
        return ("CT at 3-6 months, then consider CT at 18-24 months (Fleischner 2017, multiple solid nodules 6-8 mm)."
                if multiple else
                "CT at 6-12 months, then consider CT at 18-24 months (Fleischner 2017, solid nodule 6-8 mm).")
    if multiple:
        return "CT at 3-6 months, then consider CT at 18-24 months (Fleischner 2017, multiple solid nodules > 8 mm)."
    return "Consider CT at 3 months, PET/CT or tissue sampling (Fleischner 2017, solid nodule > 8 mm)."


def find_nodules(volume: np.ndarray, filled: np.ndarray, spacing: tuple[float, float, float]) -> list[dict[str, Any]]:
    dz, dy, dx = spacing
    voxel_mm3 = dz * dy * dx
    inner = ndimage.binary_erosion(filled, iterations=2)
    solid = (volume > NODULE_HU) & inner
    labels, count = ndimage.label(solid)
    nodules = []
    for index, box in enumerate(ndimage.find_objects(labels), start=1):
        if box is None:
            continue
        component = labels[box] == index
        voxels = int(component.sum())
        volume_mm3 = voxels * voxel_mm3
        diameter = float((6 * volume_mm3 / np.pi) ** (1 / 3))  # equivalent-sphere diameter
        if not MIN_NODULE_MM <= diameter <= MAX_NODULE_MM:
            continue
        extent = max((box[0].stop - box[0].start) * dz, (box[1].stop - box[1].start) * dy, (box[2].stop - box[2].start) * dx)
        compactness = volume_mm3 / (np.pi / 6 * extent ** 3)  # 1.0 for a sphere, low for vessels
        if compactness < 0.25:
            continue
        cz, cy, cx = ndimage.center_of_mass(component)
        z, y, x = cz + box[0].start, cy + box[1].start, cx + box[2].start
        nodules.append({
            "diameter_mm": round(diameter, 1),
            "volume_mm3": round(volume_mm3),
            "mean_hu": round(float(volume[box][component].mean())),
            "slice": int(round(z)),
            "x": int(round(x)),
            "y": int(round(y)),
            "side": "right" if x < volume.shape[2] / 2 else "left",  # radiological convention: patient right on image left
        })
    nodules.sort(key=lambda n: n["diameter_mm"], reverse=True)
    return nodules[:10]


def analyze_chest_ct(
    volume: np.ndarray, spacing: tuple[float, float, float], ai_labels: np.ndarray | None = None
) -> dict[str, Any] | None:
    """Return findings, or None when no lungs are visible (not a chest CT).

    ai_labels: optional U-Net lung labels (1 right, 2 left). When given, the rules run
    inside the AI mask and the threshold mask is kept for comparison.
    """
    voxel_ml = spacing[0] * spacing[1] * spacing[2] / 1000
    _, threshold_mask = segment_lungs(volume, voxel_ml)
    threshold_ml = float(threshold_mask.sum() * voxel_ml)
    use_ai = ai_labels is not None and float((ai_labels > 0).sum() * voxel_ml) >= 200
    filled = ai_labels > 0 if use_ai else threshold_mask
    lung_ml = float(filled.sum() * voxel_ml)
    if lung_ml < 200:
        return None

    parenchyma = volume[filled]
    laa = float((parenchyma < EMPHYSEMA_HU).mean() * 100)
    nodules = find_nodules(volume, filled, spacing)

    findings = []
    if laa >= EMPHYSEMA_THRESHOLD_PCT:
        findings.append({
            "code": "EMPHYSEMA_INDEX",
            "severity": "WARNING",
            "title": f"Emphysema pattern: LAA%-950 = {laa:.1f}%",
            "detail": f"{laa:.1f}% of lung voxels are below {EMPHYSEMA_HU} HU (threshold {EMPHYSEMA_THRESHOLD_PCT:.0f}%). "
                      "Correlate with spirometry; quantitative thresholds assume an inspiratory, non-contrast scan.",
        })
    else:
        findings.append({
            "code": "EMPHYSEMA_INDEX",
            "severity": "OK",
            "title": f"No emphysema pattern: LAA%-950 = {laa:.1f}%",
            "detail": f"{laa:.1f}% of lung voxels are below {EMPHYSEMA_HU} HU, under the {EMPHYSEMA_THRESHOLD_PCT:.0f}% threshold.",
        })

    if nodules:
        multiple = len(nodules) > 1
        for number, nodule in enumerate(nodules, start=1):
            nodule["recommendation"] = fleischner(nodule["diameter_mm"], multiple)
            findings.append({
                "code": "LUNG_NODULE",
                "severity": "WARNING" if nodule["diameter_mm"] >= 6 else "INFO",
                "title": f"Nodule {number}: {nodule['diameter_mm']} mm, {nodule['side']} lung, slice {nodule['slice'] + 1}",
                "detail": f"Solid, mean {nodule['mean_hu']} HU, volume {nodule['volume_mm3']} mm³. {nodule['recommendation']}",
            })
    else:
        findings.append({
            "code": "LUNG_NODULE",
            "severity": "OK",
            "title": "No lung nodule candidates between 3 and 30 mm",
            "detail": "No compact solid structure of nodule size was found inside the segmented lungs.",
        })

    parts = []
    if laa >= EMPHYSEMA_THRESHOLD_PCT:
        parts.append("Emphysema pattern")
    if nodules:
        parts.append(f"{len(nodules)} lung nodule(s), largest {nodules[0]['diameter_mm']} mm")
    prediction = " + ".join(parts) if parts else "No emphysema pattern or nodule candidates"

    scores = {
        "Lung volume (L)": round(lung_ml / 1000, 2),
        "LAA%-950": round(laa, 1),
        "Nodule candidates": len(nodules),
        "Largest nodule (mm)": nodules[0]["diameter_mm"] if nodules else 0,
    }
    if use_ai:
        right = float((ai_labels == 1).sum() * voxel_ml) / 1000
        left = float((ai_labels == 2).sum() * voxel_ml) / 1000
        threshold_laa = float((volume[threshold_mask] < EMPHYSEMA_HU).mean() * 100) if threshold_mask.any() else 0.0
        both = (ai_labels > 0) & threshold_mask
        dice = 2 * both.sum() / max(1, (ai_labels > 0).sum() + threshold_mask.sum())
        scores.update({
            "Right lung (L, AI)": round(right, 2),
            "Left lung (L, AI)": round(left, 2),
            "LAA%-950, threshold mask": round(threshold_laa, 1),
            "AI vs threshold agreement (Dice)": round(float(dice), 2),
        })
        findings.insert(0, {
            "code": "AI_SEGMENTATION",
            "severity": "OK" if dice >= 0.8 else "INFO",
            "title": f"U-Net lung segmentation: {lung_ml / 1000:.2f} L (right {right:.2f} L, left {left:.2f} L)",
            "detail": f"Rules ran inside the AI mask. Agreement with the HU-threshold mask: Dice {dice:.2f}"
                      + ("" if dice >= 0.8 else " (low: check the segmentation, e.g. dense disease or an unusual scan)") + ".",
        })

    return {
        "prediction": prediction[:100],
        "findings": findings,
        "nodules": nodules,
        "scores": scores,
        "segmentation": "ai" if use_ai else "threshold",
    }
