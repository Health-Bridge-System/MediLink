"""Shared result types for every analyzer."""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass, field

NO_FINDING = "No finding"


@dataclass
class Finding:
    """Something the clinician should look at, placed on a slice of the series."""

    label: str
    score: float
    text: str
    slice_index: int | None = None  # index in the sorted series
    sop_uid: str | None = None
    row: float | None = None  # pixel centre on that slice
    col: float | None = None
    radius_px: float | None = None
    size_mm: float | None = None


@dataclass
class Analysis:
    model: str
    prediction: str
    confidence: float
    scores: dict[str, float]
    series_uid: str = ""
    findings: list[Finding] = field(default_factory=list)
    measurements: dict[str, float] = field(default_factory=dict)
    guidance: list[str] = field(default_factory=list)
    heatmap_file: str | None = None
    disclaimer: str = (
        "Decision support only. Rule-based measurements and model outputs must be "
        "confirmed by a radiologist; not validated for clinical use."
    )

    def to_dict(self) -> dict:
        return asdict(self)


def logistic(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x))


def pick(scores: dict[str, float], threshold: float = 0.5) -> tuple[str, float]:
    """Top finding if it passes the threshold, otherwise 'No finding'."""
    label, score = max(((k, v) for k, v in scores.items() if k != NO_FINDING), key=lambda kv: kv[1], default=(NO_FINDING, 0.0))
    if score >= threshold:
        return label, round(score, 4)
    return NO_FINDING, round(scores.get(NO_FINDING, 1 - score), 4)


def rounded(scores: dict[str, float]) -> dict[str, float]:
    return {k: round(float(v), 4) for k, v in scores.items()}
