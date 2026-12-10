import io
import os
import zipfile
from collections import Counter
from typing import Any

import numpy as np
import pydicom
import requests
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

ORTHANC_URL = os.getenv("ORTHANC_URL", "http://orthanc:8042").rstrip("/")
TIMEOUT = int(os.getenv("REQUEST_TIMEOUT_SECONDS", "120"))

app = FastAPI(
    title="MediLink Imaging CDSS",
    version="1.0.0",
    description=(
        "Explainable DICOM metadata and image-quality checks. "
        "This service does not diagnose disease or replace a radiologist."
    ),
)


class AnalyzeRequest(BaseModel):
    study_id: int = Field(gt=0)
    dicom_study_uid: str = Field(min_length=5, max_length=128)
    modality: str | None = None
    expected_patient_id: str | None = None


def add_check(checks: list[dict[str, Any]], code: str, severity: str,
              title: str, detail: str) -> None:
    checks.append({
        "code": code,
        "severity": severity,
        "passed": severity in ("INFO", "OK"),
        "title": title,
        "detail": detail,
    })


def load_study_datasets(study_uid: str):
    try:
        found = requests.post(
            f"{ORTHANC_URL}/tools/find",
            json={"Level": "Study", "Query": {"StudyInstanceUID": study_uid}},
            timeout=30,
        )
        found.raise_for_status()
        orthanc_ids = found.json()
    except requests.RequestException as exc:
        raise HTTPException(status_code=503, detail=f"Cannot query PACS: {exc}") from exc

    if not orthanc_ids:
        raise HTTPException(status_code=404, detail="The DICOM study is not present in PACS.")

    try:
        archive = requests.get(
            f"{ORTHANC_URL}/studies/{orthanc_ids[0]}/archive",
            timeout=TIMEOUT,
        )
        archive.raise_for_status()
        with zipfile.ZipFile(io.BytesIO(archive.content)) as zipped:
            datasets = []
            for name in zipped.namelist():
                if name.endswith("/") or name.lower().endswith("manifest.json"):
                    continue
                try:
                    data = zipped.read(name)
                    ds = pydicom.dcmread(io.BytesIO(data), force=True)
                    if getattr(ds, "SOPInstanceUID", None):
                        datasets.append(ds)
                except Exception:
                    continue
    except requests.RequestException as exc:
        raise HTTPException(status_code=503, detail=f"Cannot retrieve DICOM archive from PACS: {exc}") from exc
    except zipfile.BadZipFile as exc:
        raise HTTPException(status_code=502, detail="PACS returned an invalid DICOM archive.") from exc

    if not datasets:
        raise HTTPException(status_code=422, detail="No readable DICOM instances were found in this PACS study.")
    return datasets


def quality_report(datasets: list[Any], expected_modality: str | None, expected_patient_id: str | None = None) -> dict[str, Any]:
    checks: list[dict[str, Any]] = []
    modalities = Counter(str(getattr(ds, "Modality", "UNKNOWN")) for ds in datasets)
    series_uids = {str(getattr(ds, "SeriesInstanceUID", "")) for ds in datasets}
    series_uids.discard("")
    missing = Counter()
    pixel_present = 0
    pixel_decoded = 0
    dimensions: set[tuple[int, int]] = set()
    dynamic_ranges: list[int] = []
    decode_errors = 0

    required_tags = ("PatientID", "StudyInstanceUID", "SeriesInstanceUID", "SOPInstanceUID", "Modality")
    for ds in datasets:
        for tag in required_tags:
            if not str(getattr(ds, tag, "")).strip():
                missing[tag] += 1

        rows = int(getattr(ds, "Rows", 0) or 0)
        cols = int(getattr(ds, "Columns", 0) or 0)
        if rows > 0 and cols > 0:
            dimensions.add((rows, cols))

        has_pixels = hasattr(ds, "PixelData") or hasattr(ds, "FloatPixelData") or hasattr(ds, "DoubleFloatPixelData")
        if has_pixels:
            pixel_present += 1
            try:
                pixels = np.asarray(ds.pixel_array)
                if pixels.size:
                    pixel_decoded += 1
                    finite = pixels[np.isfinite(pixels)]
                    if finite.size:
                        dynamic_ranges.append(int(np.max(finite) - np.min(finite)))
            except Exception:
                decode_errors += 1

    add_check(
        checks,
        "PACS_INSTANCES",
        "INFO",
        "DICOM instances retrieved",
        f"Retrieved {len(datasets)} instance(s) across {len(series_uids)} series from the PACS.",
    )

    if missing:
        description = ", ".join(f"{tag} ({count} instance(s))" for tag, count in sorted(missing.items()))
        add_check(
            checks,
            "REQUIRED_METADATA",
            "WARNING",
            "Some DICOM metadata is incomplete",
            f"Missing or empty: {description}. Verify the source acquisition and patient/study demographics.",
        )
    else:
        add_check(
            checks,
            "REQUIRED_METADATA",
            "INFO",
            "Core DICOM identifiers are present",
            "Patient, study, series, SOP instance identifiers and modality are present in all inspected instances.",
        )

    dicom_patient_ids = {str(getattr(ds, "PatientID", "")).strip() for ds in datasets}
    dicom_patient_ids.discard("")
    if expected_patient_id and dicom_patient_ids and dicom_patient_ids != {expected_patient_id}:
        add_check(
            checks,
            "PATIENT_ID_MATCH",
            "WARNING",
            "DICOM Patient ID differs from the MediLink patient",
            "The DICOM PatientID does not exactly match the national ID on the selected MediLink order. This can be normal across different hospital systems, but the radiologist must verify patient identity before interpreting or signing the report.",
        )
    elif expected_patient_id and dicom_patient_ids:
        add_check(
            checks,
            "PATIENT_ID_MATCH",
            "INFO",
            "DICOM Patient ID matches the selected patient",
            "The DICOM PatientID matches the patient identifier on the selected MediLink order.",
        )
    else:
        add_check(
            checks,
            "PATIENT_ID_MATCH",
            "WARNING",
            "Patient identity could not be cross-checked",
            "The DICOM PatientID or the selected MediLink patient identifier is missing. Verify identity before reporting.",
        )

    if len(modalities) > 1:
        add_check(
            checks,
            "MODALITY_CONSISTENCY",
            "WARNING",
            "More than one modality was found",
            f"Observed modalities: {', '.join(f'{name} ({count})' for name, count in sorted(modalities.items()))}. Confirm that the selected order matches the uploaded study.",
        )
    elif modalities:
        actual = next(iter(modalities))
        if expected_modality and actual not in (expected_modality, "OT", "SC"):
            add_check(
                checks,
                "ORDER_MODALITY",
                "WARNING",
                "DICOM modality differs from the ordered service",
                f"The order expects {expected_modality}, but the uploaded DICOM reports {actual}. Confirm the correct study was selected.",
            )
        else:
            add_check(
                checks,
                "MODALITY_CONSISTENCY",
                "INFO",
                "Modality is consistent",
                f"All inspected instances report modality {actual}.",
            )

    if pixel_present == 0:
        add_check(
            checks,
            "PIXEL_DATA",
            "WARNING",
            "No image pixel data found",
            "The inspected objects do not contain standard pixel data. This may be a non-image DICOM object or an incomplete export.",
        )
    elif pixel_decoded == pixel_present:
        add_check(
            checks,
            "PIXEL_DATA",
            "INFO",
            "Image pixel data decoded",
            f"Decoded pixel data for all {pixel_decoded} image instance(s).",
        )
    else:
        add_check(
            checks,
            "PIXEL_DATA",
            "WARNING",
            "Some pixel data could not be decoded",
            f"Decoded {pixel_decoded} of {pixel_present} instance(s); {decode_errors} decoding attempt(s) failed. A transfer-syntax decoder may be required. The viewer may still display the source through its own decoder.",
        )

    if dynamic_ranges:
        low = min(dynamic_ranges)
        high = max(dynamic_ranges)
        if high < 16:
            add_check(
                checks,
                "PIXEL_DYNAMIC_RANGE",
                "WARNING",
                "Very limited pixel intensity range",
                f"Observed per-instance intensity ranges from {low} to {high}. Confirm that the exported pixel data is not blank or incorrectly scaled.",
            )
        else:
            add_check(
                checks,
                "PIXEL_DYNAMIC_RANGE",
                "INFO",
                "Pixel intensity variation detected",
                f"Observed per-instance intensity ranges from {low} to {high}. This is a technical pixel-data check, not an assessment of anatomy or pathology.",
            )

    if dimensions:
        sizes = sorted(dimensions)
        add_check(
            checks,
            "IMAGE_DIMENSIONS",
            "INFO",
            "Image dimensions read",
            "Observed image dimensions: " + ", ".join(f"{rows} × {cols}" for rows, cols in sizes[:5]) + (" …" if len(sizes) > 5 else "") + ".",
        )

    warning_count = sum(1 for check in checks if check["severity"] == "WARNING")
    if warning_count:
        prediction = "Image quality review: attention required"
        summary = f"Technical review completed with {warning_count} warning(s). Review the checks below and confirm the source study before reporting."
    else:
        prediction = "Image quality review: no technical warnings"
        summary = "Technical metadata and available pixel-data checks completed without warnings. This does not indicate that the study is clinically normal."

    return {
        "kind": "image_quality",
        "summary": summary,
        "checks": checks,
        "instance_count": len(datasets),
        "series_count": len(series_uids),
        "modality_counts": dict(modalities),
        "is_diagnostic": False,
        "limitations": [
            "This service performs technical DICOM metadata and pixel-data quality checks only.",
            "It does not detect, classify, exclude, or diagnose disease.",
            "A qualified radiologist must interpret the images and issue the clinical report.",
        ],
        "prediction": prediction,
        "confidence": None,
    }


@app.get("/health")
def health():
    try:
        response = requests.get(f"{ORTHANC_URL}/system", timeout=5)
        response.raise_for_status()
        pacs = response.json()
        return {
            "status": "ok",
            "service": "MediLink Imaging CDSS",
            "pacs_connected": True,
            "pacs_name": pacs.get("Name", "Orthanc"),
        }
    except requests.RequestException as exc:
        return {
            "status": "degraded",
            "service": "MediLink Imaging CDSS",
            "pacs_connected": False,
            "detail": str(exc),
        }


@app.post("/analyze")
def analyze(request: AnalyzeRequest):
    datasets = load_study_datasets(request.dicom_study_uid)
    result = quality_report(datasets, request.modality, request.expected_patient_id)
    return {
        "model": "MediLink-DICOM-QC-Rules-v1",
        "prediction": result["prediction"],
        "confidence": result["confidence"],
        "scores": None,
        "heatmap_path": None,
        "kind": result["kind"],
        "summary": result["summary"],
        "checks": result["checks"],
        "instance_count": result["instance_count"],
        "series_count": result["series_count"],
        "modality_counts": result["modality_counts"],
        "is_diagnostic": result["is_diagnostic"],
        "limitations": result["limitations"],
    }
