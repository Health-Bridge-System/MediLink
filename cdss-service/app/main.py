"""MediLink CDSS service.

POST /analyze is the contract the backend already uses (backend/src/modules/cdss/cdss.client.js):
it reads the study's DICOM files from Orthanc, runs the analyzer for the modality
and answers { model, prediction, confidence, scores, heatmap_path }.
"""

from __future__ import annotations

import json
import logging
import re

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from .analyzers import analyze_series, choose_series
from .orthanc import Orthanc, OrthancError, StudyNotFound
from .settings import settings
from .synth import build_series
from .volume import load_series

log = logging.getLogger("cdss")
UID = r"^[0-9]+(\.[0-9]+)*$"
HEATMAP_URL = "/api/dicom/heatmaps/"  # served to the browser through the MediLink backend

app = FastAPI(title="MediLink CDSS", version="1.0.0")


def orthanc() -> Orthanc:
    return Orthanc()


class AnalyzeRequest(BaseModel):
    study_id: int | None = None
    dicom_study_uid: str = Field(pattern=UID, max_length=64)
    modality: str = Field(default="CR", max_length=10)


class DemoSeries(BaseModel):
    series_uid: str = Field(pattern=UID, max_length=64)
    modality: str = Field(max_length=10)
    body_part: str | None = Field(default=None, max_length=50)
    description: str | None = Field(default=None, max_length=255)
    num_instances: int = Field(default=1, ge=1, le=5000)


class DemoPatient(BaseModel):
    id: str = Field(default="ML-00000", max_length=64)
    name: str = Field(default="SYNTHETIC^PATIENT", max_length=64)
    sex: str = Field(default="O", pattern="^[MFO]$")
    accession: str = Field(default="", max_length=16)


class DemoRequest(BaseModel):
    study_uid: str = Field(pattern=UID, max_length=64)
    patient: DemoPatient = DemoPatient()
    series: list[DemoSeries] = Field(min_length=1, max_length=20)


@app.get("/health")
def health():
    pacs = "up"
    try:
        orthanc().client.get("/system").raise_for_status()
    except Exception:  # noqa: BLE001 - health check reports, never raises
        pacs = "down"
    return {"status": "ok", "pacs": pacs, "xray_model": settings.enable_xray_model}


@app.post("/analyze")
def analyze(req: AnalyzeRequest):
    pacs = orthanc()
    try:
        study_id = pacs.find_study(req.dicom_study_uid)
        candidates = choose_series(pacs.series_of_study(study_id), req.modality.upper())
        if not candidates:
            raise HTTPException(404, "The study has no series in the PACS")
        series = load_series(pacs.series_files(candidates[0]))
    except StudyNotFound as err:
        raise HTTPException(404, str(err)) from err
    except OrthancError as err:
        raise HTTPException(502, str(err)) from err

    stem = f"study-{req.study_id or 'x'}"
    result = analyze_series(series, req.modality, settings.heatmap_dir, stem)
    payload = result.to_dict() | {"study_uid": req.dicom_study_uid, "study_id": req.study_id}

    settings.analysis_dir.mkdir(parents=True, exist_ok=True)
    (settings.analysis_dir / f"{req.dicom_study_uid}.json").write_text(json.dumps(payload))
    log.info("study %s -> %s (%.2f)", req.dicom_study_uid, result.prediction, result.confidence)

    return {
        "model": result.model,
        "prediction": result.prediction,
        "confidence": result.confidence,
        "scores": result.scores,
        "heatmap_path": HEATMAP_URL + result.heatmap_file if result.heatmap_file else None,
    }


@app.get("/analyses/{study_uid}")
def last_analysis(study_uid: str):
    if not re.match(UID, study_uid):
        raise HTTPException(400, "Invalid study UID")
    path = settings.analysis_dir / f"{study_uid}.json"
    if not path.exists():
        raise HTTPException(404, "This study has not been analysed yet")
    return json.loads(path.read_text())


@app.get("/heatmaps/{name}")
def heatmap(name: str):
    if not re.fullmatch(r"[A-Za-z0-9_-]+\.png", name):
        raise HTTPException(400, "Invalid file name")
    path = settings.heatmap_dir / name
    if not path.exists():
        raise HTTPException(404, "Heat map not found")
    return FileResponse(path, media_type="image/png")


@app.post("/demo/studies")
def demo_study(req: DemoRequest):
    """Generate synthetic DICOM series with the MediLink UIDs and store them in Orthanc."""
    pacs = orthanc()
    out = []
    for number, s in enumerate(req.series, start=1):
        files = build_series(req.study_uid, s.model_dump(), number, req.patient.model_dump())
        try:
            for f in files:
                pacs.upload(f)
        except OrthancError as err:
            raise HTTPException(502, str(err)) from err
        out.append({"series_uid": s.series_uid, "instances": len(files)})
    return {"study_uid": req.study_uid, "series": out}
