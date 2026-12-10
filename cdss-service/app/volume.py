"""Turn the DICOM files of one series into a numpy image or volume."""

from __future__ import annotations

from dataclasses import dataclass, field
from io import BytesIO

import numpy as np
import pydicom


@dataclass
class Series:
    """Pixel data in modality units (HU for CT), shape (slices, rows, cols)."""

    pixels: np.ndarray
    spacing: tuple[float, float, float]  # (slice, row, col) in mm
    modality: str
    body_part: str = ""
    description: str = ""
    series_uid: str = ""
    sop_uids: list[str] = field(default_factory=list)
    photometric: str = "MONOCHROME2"

    @property
    def is_volume(self) -> bool:
        return self.pixels.shape[0] >= 3

    @property
    def voxel_ml(self) -> float:
        s, r, c = self.spacing
        return s * r * c / 1000.0


def _frames(ds: pydicom.Dataset) -> np.ndarray:
    arr = ds.pixel_array.astype(np.float32)
    if getattr(ds, "SamplesPerPixel", 1) == 3:  # colour ultrasound -> luminance
        arr = arr @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    if arr.ndim == 2:
        arr = arr[None]
    slope = float(getattr(ds, "RescaleSlope", 1) or 1)
    intercept = float(getattr(ds, "RescaleIntercept", 0) or 0)
    return arr * slope + intercept


def _position_along_normal(ds: pydicom.Dataset) -> float | None:
    iop = getattr(ds, "ImageOrientationPatient", None)
    ipp = getattr(ds, "ImagePositionPatient", None)
    if iop is None or ipp is None:
        return None
    row, col = np.array(iop[:3], float), np.array(iop[3:], float)
    return float(np.dot(np.cross(row, col), np.array(ipp, float)))


def load_series(files: list[bytes]) -> Series:
    if not files:
        raise ValueError("The series has no images")
    datasets = [pydicom.dcmread(BytesIO(f)) for f in files]

    positions = [_position_along_normal(d) for d in datasets]
    if all(p is not None for p in positions):
        order = np.argsort(positions)
    else:
        order = np.argsort([int(getattr(d, "InstanceNumber", i) or i) for i, d in enumerate(datasets)])
    datasets = [datasets[i] for i in order]

    first = datasets[0]
    shape = (first.Rows, first.Columns)
    stacks = [_frames(d) for d in datasets if (d.Rows, d.Columns) == shape]
    pixels = np.concatenate(stacks, axis=0)

    ps = getattr(first, "PixelSpacing", None) or getattr(first, "ImagerPixelSpacing", None) or [1, 1]
    sorted_pos = sorted(p for p in positions if p is not None)
    if len(sorted_pos) >= 2:
        slice_mm = float(np.median(np.diff(sorted_pos))) or float(getattr(first, "SliceThickness", 1) or 1)
    else:
        slice_mm = float(getattr(first, "SliceThickness", 1) or 1)

    return Series(
        pixels=pixels,
        spacing=(abs(slice_mm), float(ps[0]), float(ps[1])),
        modality=str(getattr(first, "Modality", "")),
        body_part=str(getattr(first, "BodyPartExamined", "") or ""),
        description=str(getattr(first, "SeriesDescription", "") or ""),
        series_uid=str(getattr(first, "SeriesInstanceUID", "")),
        sop_uids=[str(d.SOPInstanceUID) for d in datasets],
        photometric=str(getattr(first, "PhotometricInterpretation", "MONOCHROME2")),
    )
