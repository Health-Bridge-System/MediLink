"""Brain imaging rules.

* CT head: acute blood is hyperdense (about 50-90 HU). Clusters of that density
  inside the brain, away from the skull, are flagged as possible haemorrhage.
* MR brain (T2 / FLAIR): voxels much brighter than normal brain (robust
  z-score > 4) are grouped; a large single cluster suggests a mass lesion,
  several small ones white-matter hyperintensities.
"""

from __future__ import annotations

import numpy as np
from scipy import ndimage as ndi

from ..volume import Series
from .common import NO_FINDING, Analysis, Finding, logistic, pick, rounded

PLANE = np.ones((1, 3, 3), bool)  # in-plane neighbourhood: slices may be thick


def _clusters(mask: np.ndarray, series: Series, min_ml: float) -> list[dict]:
    labels, n = ndi.label(mask)
    out = []
    for idx, sl in enumerate(ndi.find_objects(labels), start=1):
        if sl is None:
            continue
        region = labels[sl] == idx
        ml = float(region.sum()) * series.voxel_ml
        if ml < min_ml:
            continue
        cz, cy, cx = ndi.center_of_mass(region)
        radius_mm = (3 * ml * 1000 / (4 * np.pi)) ** (1 / 3)
        out.append({"ml": ml, "slice": int(round(sl[0].start + cz)), "row": float(sl[1].start + cy), "col": float(sl[2].start + cx), "radius_px": radius_mm / series.spacing[1]})
    out.sort(key=lambda c: c["ml"], reverse=True)
    return out


def _finding(series: Series, label: str, score: float, text: str, c: dict) -> Finding:
    k = min(c["slice"], len(series.sop_uids) - 1)
    return Finding(label, round(score, 4), text, k, series.sop_uids[k] if series.sop_uids else None, round(c["row"], 1), round(c["col"], 1), round(c["radius_px"], 1), round(2 * c["radius_px"] * series.spacing[1], 1))


def analyze_ct_head(series: Series) -> Analysis:
    hu = series.pixels
    brain = (hu > 0) & (hu < 100)
    skull = ndi.binary_dilation(hu > 300, iterations=3)
    brain &= ~skull
    blood = (hu >= 50) & (hu <= 90) & brain
    blood = ndi.binary_opening(blood, iterations=1)
    clusters = _clusters(blood, series, min_ml=0.3)
    total = sum(c["ml"] for c in clusters)

    scores = {"Hemorrhage": logistic((total - 0.5) / 0.3) if clusters else 0.02}
    scores[NO_FINDING] = 1 - scores["Hemorrhage"]
    prediction, confidence = pick(scores)
    findings = [_finding(series, "Hemorrhage", scores["Hemorrhage"], f"Hyperdense focus {c['ml']:.1f} mL (50-90 HU)", c) for c in clusters[:5]]
    guidance = ["Hyperdense intracranial focus: urgent radiologist review; consider CTA if atypical."] if clusters else ["No hyperdense focus above 0.3 mL."]
    return Analysis("medilink-rules/ct-head-v1", prediction, confidence, rounded(scores), series.series_uid, findings, {"hyperdense_ml": round(total, 2)}, guidance)


def analyze_mr_brain(series: Series) -> Analysis:
    img = series.pixels.astype(np.float32)
    head = img > np.percentile(img, 60)
    head = np.stack([ndi.binary_fill_holes(s) for s in ndi.binary_opening(head, structure=PLANE, iterations=2)])
    head = ndi.binary_erosion(head, structure=PLANE, iterations=3)  # drop scalp
    if head.sum() < 500:
        return Analysis("medilink-rules/mr-brain-v1", "Brain not found", 0.0, {NO_FINDING: 0.0}, series.series_uid)

    values = img[head]
    median = float(np.median(values))
    mad = float(np.median(np.abs(values - median))) * 1.4826 or 1.0
    z = (img - median) / mad
    bright = (z > 4) & head
    bright = ndi.binary_opening(bright, iterations=1)
    clusters = _clusters(bright, series, min_ml=0.05)
    largest = clusters[0]["ml"] if clusters else 0.0
    total = sum(c["ml"] for c in clusters)

    scores = {
        "Mass lesion": logistic((largest - 4.0) / 1.5) if clusters else 0.02,
        "White-matter hyperintensity": logistic((total - largest - 0.5) / 0.3) if len(clusters) > 1 else 0.02,
        "Hemorrhage": 0.02,  # not assessable on T2/FLAIR alone with these rules
    }
    scores[NO_FINDING] = 1 - max(scores.values())
    prediction, confidence = pick(scores)

    findings = []
    for i, c in enumerate(clusters[:6]):
        label = "Mass lesion" if i == 0 and c["ml"] >= 4 else "White-matter hyperintensity"
        findings.append(_finding(series, label, scores[label], f"Hyperintense region {c['ml']:.2f} mL", c))

    guidance = []
    if scores["Mass lesion"] >= 0.5:
        guidance.append(f"Hyperintense region of {largest:.1f} mL: consider contrast-enhanced MRI to characterise a mass.")
    if scores["White-matter hyperintensity"] >= 0.5:
        guidance.append("Multiple small hyperintensities: grade with the Fazekas scale; correlate with vascular risk factors.")
    if not guidance:
        guidance.append("No hyperintense region above the rule thresholds.")
    return Analysis("medilink-rules/mr-brain-v1", prediction, confidence, rounded(scores), series.series_uid, findings,
                    {"hyperintense_total_ml": round(total, 2), "largest_cluster_ml": round(largest, 2), "cluster_count": len(clusters)}, guidance)
