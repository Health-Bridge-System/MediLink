"""Picks the analyzer for a study from its modality and body part."""

from __future__ import annotations

from pathlib import Path

from ..settings import settings
from ..volume import Series
from .common import NO_FINDING, Analysis


def choose_series(all_series: list[dict], modality: str) -> list[dict]:
    """Orthanc series ordered by preference: FLAIR > T2 for MR, thinnest/most slices for CT."""

    def rank(s: dict) -> tuple:
        desc = s.get("MainDicomTags", {}).get("SeriesDescription", "").upper()
        count = len(s.get("Instances", []))
        if modality == "MR":
            return ("FLAIR" in desc, "T2" in desc, count)
        return (count,)

    return sorted(all_series, key=rank, reverse=True)


def unsupported(series: Series, why: str) -> Analysis:
    return Analysis("medilink-rules/none", "Not analysed", 0.0, {NO_FINDING: 0.0}, series.series_uid, guidance=[why])


def analyze_series(series: Series, modality: str, heatmap_dir: Path, stem: str) -> Analysis:
    body = (series.body_part or "").upper()
    mod = (series.modality or modality).upper()

    if mod in ("CR", "DX"):
        if body and body not in ("CHEST", "THORAX", "LUNG"):
            return unsupported(series, f"No validated model for {body.lower()} radiographs; only chest X-rays are analysed.")
        if not settings.enable_xray_model:
            return unsupported(series, "The chest X-ray model is switched off (CDSS_ENABLE_XRAY_MODEL=0).")
        from . import chest_xray

        try:
            return chest_xray.analyze(series, heatmap_dir, stem)
        except chest_xray.ModelUnavailable as err:
            return unsupported(series, str(err))

    if mod == "CT":
        if body in ("HEAD", "BRAIN"):
            from .head import analyze_ct_head

            return analyze_ct_head(series)
        if body in ("", "CHEST", "THORAX", "LUNG"):
            from .ct_chest import analyze

            return analyze(series)
        return unsupported(series, f"No rules for {body.lower()} CT yet; chest and head CT are analysed.")

    if mod == "MR":
        if body and body not in ("HEAD", "BRAIN"):
            return unsupported(series, f"No rules for {body.lower()} MRI yet; brain MRI is analysed.")
        from .head import analyze_mr_brain

        return analyze_mr_brain(series)

    return unsupported(series, f"No analysis is available for {mod or 'this'} studies.")
