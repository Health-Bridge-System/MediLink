import io
import os
import zipfile
from collections import Counter
from typing import Any

import json
from collections import OrderedDict

import numpy as np
import pydicom
import requests
import hmac

from fastapi import Depends, FastAPI, Header, HTTPException, Response
from pydantic import BaseModel, Field

import logging

import lung_ai
import xray_ai
from ct_analysis import analyze_chest_ct, build_volume

log = logging.getLogger("cdss")
# AI models can be switched off (e.g. on a machine without the weights): the rules still run.
AI_ENABLED = os.getenv("CDSS_AI_ENABLED", "true").lower() == "true"

ORTHANC_URL = os.getenv("ORTHANC_URL", "http://orthanc:8042").rstrip("/")
TIMEOUT = int(os.getenv("REQUEST_TIMEOUT_SECONDS", "120"))
# Orthanc runs with authentication; the CDSS signs in with its own account.
ORTHANC_AUTH = (os.getenv("ORTHANC_USERNAME"), os.getenv("ORTHANC_PASSWORD")) if os.getenv("ORTHANC_USERNAME") else None
# Every endpoint except /health needs this key in the X-API-Key header.
CDSS_API_KEY = os.getenv("CDSS_API_KEY", "")


def require_api_key(x_api_key: str = Header(default="")):
    if not CDSS_API_KEY:
        raise HTTPException(status_code=503, detail="CDSS_API_KEY is not configured.")
    if not hmac.compare_digest(x_api_key.encode(), CDSS_API_KEY.encode()):
        raise HTTPException(status_code=401, detail="Invalid or missing API key.")

app = FastAPI(
    title="MediLink Imaging CDSS",
    version="3.0.0",
    description=(
        "AI and rule-based imaging decision support: a DenseNet-121 chest X-ray classifier "
        "with Grad-CAM, U-Net lung segmentation for chest CT, guideline rules (emphysema index, "
        "Fleischner 2017) and DICOM quality checks. Decision support only: it does not replace a radiologist."
    ),
)


@app.on_event("startup")
def load_models() -> None:
    if not AI_ENABLED:
        return
    for name, warm in (("X-ray classifier", xray_ai.warm_up), ("lung U-Net", lung_ai.warm_up)):
        try:
            warm()
        except Exception as exc:  # the service still answers with rules only
            log.warning("Could not load the %s: %s", name, exc)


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


_CACHE: "OrderedDict[str, list]" = OrderedDict()


def load_study_datasets(study_uid: str):
    if study_uid in _CACHE:
        _CACHE.move_to_end(study_uid)
        return _CACHE[study_uid]
    datasets = _fetch_study_datasets(study_uid)
    _CACHE[study_uid] = datasets
    while len(_CACHE) > 4:
        _CACHE.popitem(last=False)
    return datasets


def _fetch_study_datasets(study_uid: str):
    try:
        found = requests.post(
            f"{ORTHANC_URL}/tools/find",
            json={"Level": "Study", "Query": {"StudyInstanceUID": study_uid}},
            auth=ORTHANC_AUTH,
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
            auth=ORTHANC_AUTH,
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
        response = requests.get(f"{ORTHANC_URL}/system", auth=ORTHANC_AUTH, timeout=5)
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


def largest_series(datasets: list[Any], series_uid: str | None = None) -> list[Any]:
    groups: dict[str, list[Any]] = {}
    for ds in datasets:
        groups.setdefault(str(getattr(ds, "SeriesInstanceUID", "")), []).append(ds)
    if series_uid:
        if series_uid not in groups:
            raise HTTPException(status_code=404, detail="Series not found in this study.")
        return groups[series_uid]
    return max(groups.values(), key=len)


@app.post("/analyze", dependencies=[Depends(require_api_key)])
def analyze(request: AnalyzeRequest):
    datasets = load_study_datasets(request.dicom_study_uid)
    result = quality_report(datasets, request.modality, request.expected_patient_id)
    response = {
        "model": "MediLink-DICOM-QC-Rules-v1",
        "prediction": result["prediction"],
        "confidence": result["confidence"],
        "scores": None,
        "heatmap_path": None,
        "kind": result["kind"],
        "summary": result["summary"],
        "checks": result["checks"],
        "findings": [],
        "nodules": [],
        "instance_count": result["instance_count"],
        "series_count": result["series_count"],
        "modality_counts": result["modality_counts"],
        "is_diagnostic": result["is_diagnostic"],
        "limitations": result["limitations"],
    }

    modality = next(iter(result["modality_counts"]), request.modality)
    if modality in ("CR", "DX"):
        return add_xray_ai(response, datasets)
    if modality != "CT":
        response["limitations"] = response["limitations"] + [
            f"Guideline-based image analysis is implemented for chest CT; {modality or 'this'} studies receive quality checks only.",
        ]
        return response

    ai_labels, ai_error = None, None
    try:
        volume, spacing, _ = build_volume(largest_series(datasets))
        if AI_ENABLED and volume.shape[0] >= 5:
            try:
                ai_labels = lung_ai.segment_lungs_ai(volume)
            except Exception as exc:
                ai_error = str(exc)
        chest = analyze_chest_ct(volume, spacing, ai_labels) if volume.shape[0] >= 5 else None
    except Exception as exc:  # keep the quality report even if the volume cannot be built
        response["limitations"] = response["limitations"] + [f"Volume analysis skipped: {exc}"]
        return response

    if chest is None:
        response["limitations"] = response["limitations"] + [
            "No lung fields were found, so the chest CT rules were not applied.",
        ]
        return response

    warnings = sum(1 for f in chest["findings"] if f["severity"] == "WARNING")
    with_ai = chest["segmentation"] == "ai"
    response.update({
        "model": f"{lung_ai.MODEL_NAME} + ChestCT-Guidelines-v1" if with_ai else "MediLink-ChestCT-Guidelines-v1",
        "ai": {"model": lung_ai.MODEL_NAME, "task": "lung segmentation"} if with_ai else None,
        "kind": "chest_ct_guidelines",
        "prediction": chest["prediction"],
        "scores": chest["scores"],
        "findings": chest["findings"],
        "nodules": chest["nodules"],
        "summary": (
            f"Chest CT analysed with {'AI lung segmentation and ' if with_ai else ''}published rules: "
            f"{warnings} finding(s) need attention. Review each finding on the images before reporting."
            if warnings else
            f"Chest CT analysed with {'AI lung segmentation and ' if with_ai else ''}published rules: "
            "no emphysema pattern and no nodule of 6 mm or more."
        ),
        "limitations": ([
            "Lung mask from the lungmask R231 U-Net (trained on 231 clinical CTs); it was not validated in this center.",
        ] if with_ai else [
            f"AI lung segmentation unavailable ({ai_error or 'disabled'}); HU-threshold segmentation was used.",
        ]) + [
            "Emphysema index uses the LAA%-950 threshold of 5%; it assumes an inspiratory, non-contrast CT.",
            "Nodule candidates are found by density and shape; vessels, scars or atelectasis can be mistaken for nodules.",
            "Fleischner 2017 advice applies to incidental solid nodules in adults 35+ without known cancer.",
            "Decision support only: a radiologist must confirm every finding and issue the report.",
        ],
    })
    return response


def add_xray_ai(response: dict[str, Any], datasets: list[Any]) -> dict[str, Any]:
    """Chest radiograph: DenseNet-121 probabilities and a Grad-CAM map, next to the quality checks."""
    if not AI_ENABLED:
        response["limitations"] = response["limitations"] + ["The X-ray AI model is disabled (CDSS_AI_ENABLED=false)."]
        return response
    image = next((ds for ds in datasets if getattr(ds, "Rows", 0) and "PixelData" in ds), None)
    if image is None:
        return response
    try:
        ai = xray_ai.analyze_chest_xray(image)
    except Exception as exc:
        log.exception("X-ray AI failed")
        response["limitations"] = response["limitations"] + [f"The X-ray AI model could not analyse this image: {exc}"]
        return response
    positives = sum(1 for f in ai["findings"] if f["severity"] == "WARNING")
    response.update({
        "model": xray_ai.MODEL_NAME,
        "kind": "xray_ai",
        "ai": {"model": xray_ai.MODEL_NAME, "task": "chest X-ray classification", "operating_point": xray_ai.POSITIVE},
        "prediction": ai["prediction"],
        "confidence": ai["confidence"],
        "scores": ai["scores"],
        "findings": ai["findings"],
        "heatmap": ai["heatmap"],
        "heatmap_label": ai["heatmap_label"],
        "summary": (
            f"AI classifier flagged {positives} finding(s) on this chest radiograph. "
            "The heat map shows where the model looked; confirm every finding on the image."
            if positives else
            "AI classifier found no finding above its operating point. This does not rule out disease."
        ),
        "limitations": [
            "DenseNet-121 from TorchXRayVision, trained on public adult chest X-ray datasets (frontal views); "
            "lateral views, children and portable films may score unreliably.",
            "Probabilities are calibrated so 50% is each finding's operating point; they are not the chance of disease in this patient.",
            "Grad-CAM shows the image regions that raised the top score; it is a coarse explanation, not a lesion outline.",
            "The model was not validated in this center. Decision support only: a radiologist must interpret the image.",
        ] + [l for l in response["limitations"] if "quality" in l.lower()],
    })
    return response


@app.get("/volume", dependencies=[Depends(require_api_key)])
def volume(study_uid: str, series_uid: str | None = None, max_size: int = 256):
    """Return one series as an int16 Hounsfield volume for the MediLink viewer.

    Body: raw little-endian int16 voxels in [z, y, x] order.
    Header X-Volume-Meta: JSON with shape, spacing (mm) and series details.
    """
    datasets = load_study_datasets(study_uid)
    series = largest_series(datasets, series_uid)
    try:
        vol, spacing, slices = build_volume(series)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    step = max(1, int(np.ceil(max(vol.shape[1], vol.shape[2]) / max(64, min(max_size, 512)))))
    if step > 1:
        vol = vol[:, ::step, ::step]
        spacing = (spacing[0], spacing[1] * step, spacing[2] * step)

    first = slices[0]
    meta = {
        "shape": list(vol.shape),
        "spacing": [round(v, 4) for v in spacing],
        "series_uid": str(getattr(first, "SeriesInstanceUID", "")),
        "modality": str(getattr(first, "Modality", "")),
        "description": str(getattr(first, "SeriesDescription", "")),
        "window": [float(np.atleast_1d(getattr(first, "WindowCenter", 40))[0]),
                   float(np.atleast_1d(getattr(first, "WindowWidth", 400))[0])],
    }
    body = np.clip(np.rint(vol), -32768, 32767).astype("<i2").tobytes()
    return Response(content=body, media_type="application/octet-stream",
                    headers={"X-Volume-Meta": json.dumps(meta), "Access-Control-Expose-Headers": "X-Volume-Meta"})
