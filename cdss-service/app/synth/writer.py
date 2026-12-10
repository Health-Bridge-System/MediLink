"""Write numpy images as standard DICOM files (Explicit VR Little Endian)."""

from __future__ import annotations

import datetime as dt
from io import BytesIO

import numpy as np
import pydicom
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, PYDICOM_IMPLEMENTATION_UID, generate_uid

SOP_CLASS = {
    "CT": "1.2.840.10008.5.1.4.1.1.2",
    "MR": "1.2.840.10008.5.1.4.1.1.4",
    "CR": "1.2.840.10008.5.1.4.1.1.1",
    "DX": "1.2.840.10008.5.1.4.1.1.1.1",
    "US": "1.2.840.10008.5.1.4.1.1.6.1",
}

ORIENTATION = {
    # row direction, column direction (patient LPS)
    "axial": ([1, 0, 0], [0, 1, 0]),
    "sagittal": ([0, 1, 0], [0, 0, -1]),
    "coronal": ([1, 0, 0], [0, 0, -1]),
}


def write_series(
    pixels: np.ndarray,
    *,
    study_uid: str,
    series_uid: str,
    series_number: int,
    modality: str,
    body_part: str,
    description: str,
    patient_id: str,
    patient_name: str,
    patient_sex: str = "O",
    accession: str = "",
    spacing: tuple[float, float, float] = (1.0, 1.0, 1.0),
    orientation: str = "axial",
    window: tuple[float, float] | None = None,
    study_date: dt.date | None = None,
) -> list[bytes]:
    """pixels: (slices, rows, cols) in modality units (HU for CT)."""
    study_date = study_date or dt.date.today()
    row_dir, col_dir = (np.array(v, float) for v in ORIENTATION[orientation])
    normal = np.cross(row_dir, col_dir)
    n, rows, cols = pixels.shape
    origin = -0.5 * (row_dir * cols * spacing[2] + col_dir * rows * spacing[1] + normal * n * spacing[0])

    if modality == "CT":
        stored, intercept, rep, bits = np.round(pixels + 1024).clip(0, 4095).astype(np.uint16), -1024.0, 0, 12
    elif modality == "US":
        stored, intercept, rep, bits = pixels.clip(0, 255).astype(np.uint8), 0.0, 0, 8
    else:
        stored, intercept, rep, bits = np.round(pixels).clip(0, 4095).astype(np.uint16), 0.0, 0, 12

    files = []
    for k in range(n):
        meta = FileMetaDataset()
        meta.MediaStorageSOPClassUID = SOP_CLASS[modality]
        meta.MediaStorageSOPInstanceUID = generate_uid()
        meta.TransferSyntaxUID = ExplicitVRLittleEndian
        meta.ImplementationClassUID = PYDICOM_IMPLEMENTATION_UID

        ds = Dataset()
        ds.file_meta = meta
        ds.SOPClassUID = meta.MediaStorageSOPClassUID
        ds.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
        ds.StudyInstanceUID = study_uid
        ds.SeriesInstanceUID = series_uid
        ds.FrameOfReferenceUID = study_uid + ".1" if len(study_uid) < 62 else generate_uid()
        ds.PatientName = patient_name
        ds.PatientID = patient_id
        ds.PatientSex = patient_sex
        ds.AccessionNumber = accession
        ds.StudyDate = ds.SeriesDate = ds.ContentDate = study_date.strftime("%Y%m%d")
        ds.StudyTime = ds.SeriesTime = "090000"
        ds.StudyDescription = f"{modality} {body_part}".title()
        ds.Modality = modality
        ds.BodyPartExamined = body_part.upper()
        ds.SeriesDescription = description
        ds.SeriesNumber = series_number
        ds.InstanceNumber = k + 1
        ds.Manufacturer = "MediLink synthetic phantom"
        ds.ImageComments = "SYNTHETIC TEST IMAGE - NOT PATIENT DATA"
        ds.PatientIdentityRemoved = "YES"

        ds.ImageOrientationPatient = [*map(float, row_dir), *map(float, col_dir)]
        ds.ImagePositionPatient = [float(v) for v in origin + normal * k * spacing[0]]
        ds.SliceThickness = float(spacing[0])
        ds.SliceLocation = float(np.dot(normal, origin + normal * k * spacing[0]))
        ds.PixelSpacing = [float(spacing[1]), float(spacing[2])]
        if modality in ("CR", "DX"):
            ds.ImagerPixelSpacing = ds.PixelSpacing

        ds.SamplesPerPixel = 1
        ds.PhotometricInterpretation = "MONOCHROME2"
        ds.Rows, ds.Columns = rows, cols
        ds.BitsAllocated = 8 if stored.dtype == np.uint8 else 16
        ds.BitsStored = bits
        ds.HighBit = bits - 1
        ds.PixelRepresentation = rep
        ds.RescaleIntercept = intercept
        ds.RescaleSlope = 1.0
        if window:
            ds.WindowCenter, ds.WindowWidth = float(window[0]), float(window[1])
        ds.PixelData = np.ascontiguousarray(stored[k]).tobytes()

        buf = BytesIO()
        pydicom.dcmwrite(buf, ds, enforce_file_format=True)
        files.append(buf.getvalue())
    return files
