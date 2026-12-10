"""Quantitative chest CT analysis based on published CT conventions.

* Emphysema: percentage of lung voxels below -950 HU (LAA-950). A value of
  6 % or more is the usual quantitative threshold for emphysema.
* Lung nodules: compact soft-tissue blobs inside the lungs, sized by their
  equivalent diameter and managed with the Fleischner Society 2017 table
  (solid nodule, low-risk patient).
* Consolidation: share of lung volume replaced by soft-tissue density
  (-100 to +100 HU) once vessels and nodules are removed.
"""

from __future__ import annotations

import numpy as np
from scipy import ndimage as ndi

from ..volume import Series
from .common import NO_FINDING, Analysis, Finding, logistic, pick, rounded

MODEL = "medilink-rules/ct-chest-v1"


def _body_mask(hu: np.ndarray) -> np.ndarray:
    body = hu > -500
    labels, n = ndi.label(body)
    if n == 0:
        return body
    sizes = ndi.sum(body, labels, range(1, n + 1))
    body = labels == (int(np.argmax(sizes)) + 1)
    return np.stack([ndi.binary_fill_holes(s) for s in body])


def lung_mask(hu: np.ndarray) -> np.ndarray:
    """Air inside the body, keeping the two largest connected parts (the lungs)."""
    air = (hu < -400) & _body_mask(hu)
    air = ndi.binary_opening(air, iterations=1)
    labels, n = ndi.label(air)
    if n == 0:
        return air
    sizes = ndi.sum(air, labels, range(1, n + 1))
    keep = np.argsort(sizes)[::-1][:2] + 1
    lungs = np.isin(labels, keep)
    # Fill holes slice by slice so nodules and vessels count as "inside the lung".
    return np.stack([ndi.binary_fill_holes(s) for s in lungs])


def fleischner(diameter_mm: float) -> str:
    if diameter_mm < 6:
        return "Solid nodule < 6 mm: no routine follow-up (Fleischner 2017, low risk)."
    if diameter_mm <= 8:
        return "Solid nodule 6-8 mm: CT at 6-12 months, then consider CT at 18-24 months (Fleischner 2017)."
    return "Solid nodule > 8 mm: consider CT at 3 months, PET/CT or tissue sampling (Fleischner 2017)."


def find_nodules(hu: np.ndarray, lungs: np.ndarray, spacing: tuple[float, float, float]) -> list[dict]:
    dense = (hu > -300) & lungs
    # Thin structures (vessels) disappear after an opening; round nodules survive.
    dense = ndi.binary_opening(dense, structure=np.ones((1, 3, 3)), iterations=1)
    labels, n = ndi.label(dense)
    voxel = spacing[0] * spacing[1] * spacing[2]
    out = []
    for idx, sl in enumerate(ndi.find_objects(labels), start=1):
        if sl is None:
            continue
        region = labels[sl] == idx
        vol_mm3 = float(region.sum()) * voxel
        diameter = (6 * vol_mm3 / np.pi) ** (1 / 3)
        if not 3 <= diameter <= 30:
            continue
        extent_mm = np.array([(s.stop - s.start) * sp for s, sp in zip(sl, spacing)])
        if extent_mm.max() / max(extent_mm.min(), 1e-3) > 2.5:  # elongated -> vessel
            continue
        bbox_mm3 = float(np.prod(extent_mm))
        if vol_mm3 / bbox_mm3 < 0.3:  # not compact
            continue
        cz, cy, cx = ndi.center_of_mass(region)
        out.append(
            {
                "diameter_mm": round(diameter, 1),
                "volume_mm3": round(vol_mm3, 1),
                "slice": int(round(sl[0].start + cz)),
                "row": float(sl[1].start + cy),
                "col": float(sl[2].start + cx),
                "radius_px": float(diameter / 2 / spacing[1]),
                "mask_label": idx,
            }
        )
    out.sort(key=lambda d: d["diameter_mm"], reverse=True)
    return out[:10]


def analyze(series: Series) -> Analysis:
    hu = series.pixels.astype(np.float32)
    lungs = lung_mask(hu)
    lung_voxels = int(lungs.sum())
    if lung_voxels < 1000:
        return Analysis(MODEL, "Lungs not found", 0.0, {NO_FINDING: 0.0}, series.series_uid,
                        guidance=["The lungs could not be segmented. Check that this is a chest CT in HU."])

    lung_ml = lung_voxels * series.voxel_ml
    laa950 = 100.0 * float(((hu < -950) & lungs).sum()) / lung_voxels

    nodules = find_nodules(hu, lungs, series.spacing)
    largest = nodules[0]["diameter_mm"] if nodules else 0.0

    soft = (hu > -100) & (hu < 100) & lungs
    soft = ndi.binary_opening(soft, structure=np.ones((1, 5, 5)))  # drop vessels and small dots
    consolidation_pct = 100.0 * float(soft.sum()) / lung_voxels

    scores = {
        "Emphysema": logistic((laa950 - 6.0) / 1.5),
        "Lung nodule": logistic((largest - 5.0) / 1.0) if nodules else 0.02,
        "Consolidation": logistic((consolidation_pct - 8.0) / 2.0),
    }
    scores[NO_FINDING] = 1.0 - max(scores.values())
    prediction, confidence = pick(scores)

    findings: list[Finding] = []
    for nod in nodules[:5]:
        findings.append(
            Finding(
                label="Lung nodule",
                score=round(logistic((nod["diameter_mm"] - 5.0) / 1.0), 4),
                text=f"Nodule {nod['diameter_mm']} mm ({nod['volume_mm3']:.0f} mm3). {fleischner(nod['diameter_mm'])}",
                slice_index=nod["slice"],
                sop_uid=series.sop_uids[nod["slice"]] if nod["slice"] < len(series.sop_uids) else None,
                row=round(nod["row"], 1),
                col=round(nod["col"], 1),
                radius_px=round(nod["radius_px"], 1),
                size_mm=nod["diameter_mm"],
            )
        )

    guidance = []
    if laa950 >= 6:
        guidance.append(f"LAA-950 is {laa950:.1f} % of lung volume (>= 6 %): quantitative emphysema. Correlate with spirometry.")
    if nodules:
        guidance.append(fleischner(largest))
    if consolidation_pct >= 8:
        guidance.append(f"About {consolidation_pct:.1f} % of lung shows soft-tissue density: consider consolidation or atelectasis.")
    if not guidance:
        guidance.append("No quantitative abnormality above the rule thresholds.")

    return Analysis(
        model=MODEL,
        prediction=prediction,
        confidence=confidence,
        scores=rounded(scores),
        series_uid=series.series_uid,
        findings=findings,
        measurements={
            "lung_volume_ml": round(lung_ml, 1),
            "laa950_percent": round(laa950, 2),
            "largest_nodule_mm": largest,
            "nodule_count": len(nodules),
            "consolidation_percent": round(consolidation_pct, 2),
            "mean_lung_hu": round(float(hu[lungs].mean()), 1),
        },
        guidance=guidance,
    )
