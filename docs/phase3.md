# MediLink — Phase 3: CDSS and DICOM system

Phase 3 adds real DICOM handling, an advanced viewer and image-based decision
support on top of the Phase 2 healthcare system. Everything is in new folders;
Phase 2 code is unchanged except two hook points listed at the end.

## What was added

| Requirement (project statement) | Where |
|---|---|
| **f. CDSS module** that processes DICOM images (ML model + clinical guidelines) | `cdss-service/` (Python, FastAPI, pydicom, SciPy, PyTorch / TorchXRayVision) |
| CDSS UI integrated with patient profiles | Study page → viewer side panel "CDSS on images" (findings on slices, measurements, guidance, heat map) |
| **g. DICOM viewer**: zoom, pan, rotate, contrast | `imaging/viewer/v3/render/Viewport.jsx` |
| Multiplanar reconstruction (axial, sagittal, coronal) | `imaging/viewer/v3/render/mpr.js`, MPR layout with linked crosshair |
| Volume rendering (3D) | `imaging/viewer/v3/render/VolumeRenderer.js` (WebGL2 ray casting: VR, MIP, iso-surface) |
| Windowing/levelling, sharpening, smoothing, noise reduction | `render/lut.js` (presets), `render/filters.js` (unsharp mask, Gaussian, median) |
| **Bonus**: annotations, measurements, note saving into the record | Length, angle, ROI (area + mean ± SD), notes, key images → `annotation` table |
| **Bonus**: comparison mode (history / multi-modality) | Compare layout, any series of any study of the patient, synchronised scrolling, zoom and window |
| DICOM storage | Orthanc PACS (`docker-compose.imaging.yml`), bridged by `backend/src/modules/dicom/` |

## Architecture

```
Browser (React)                     Backend (Express)                  Imaging stack (Docker)
imaging/viewer/v3  ── /api/dicom ─▶ modules/dicom  ── REST ──────────▶ Orthanc PACS :8042
  parser.js (DICOM)                   access checks (patient owns       (stores DICOM, transcodes
  series.js (volume)                  the study), upload, attach,        to uncompressed)
  Viewport / MPR / 3D                 sync imaging_series                    ▲
                                       │ event imaging.study-stored          │ DICOM files
                                       ▼                                     │
                                    modules/cdss (Phase 2) ─ POST /analyze ─▶ cdss-service :8000
                                       stores cdss_result                   (pydicom, rules, PyTorch)
```

* The viewer never talks to Orthanc directly: every file goes through
  `/api/dicom/instances/:id/file`, which checks the JWT and that a patient only
  opens their own images.
* Uploaded studies are re-labelled with MediLink's StudyInstanceUID and the
  patient's MRN (`ML-00001`) so the PACS and the record always agree.
* The `dicom` module re-uses the existing `imaging.study-stored` event, so the
  Phase 2 CDSS module runs the Python service without being edited.

### New API (`/api/dicom`)

| Method & path | Roles | |
|---|---|---|
| `GET /health` | staff | PACS / CDSS status |
| `GET /studies/:id` | owner patient, staff | Series in the PACS with instance ids |
| `GET /instances/:instanceId/file` | owner patient, staff | One DICOM file (uncompressed) |
| `POST /studies/:id/instances` | radiologist, admin | Upload one DICOM file (`application/dicom`) |
| `POST /studies/:id/attach` | radiologist, admin | Link uploaded studies, sync series, run CDSS |
| `POST /studies/:id/sync` | radiologist, admin | Re-sync series and re-run CDSS |
| `POST /studies/:id/demo` | radiologist, admin | Generate synthetic test images for the study |
| `GET /studies/:id/analysis` | staff | Full CDSS output for the viewer |
| `GET /heatmaps/:name` | staff | CDSS heat map image |
| `GET /patients/:patientId/studies` | owner patient, staff | Studies to compare |

## Setup

Requirements: Node.js 20+, Docker Desktop, (optional) Python 3.11 to run the CDSS tests locally.

```bash
# 1. Database + PACS + CDSS
docker compose -f docker-compose.yml -f docker-compose.imaging.yml up -d --build

# 2. backend/.env — add (or change) these lines
CDSS_URL="http://localhost:8000"
ORTHANC_URL="http://localhost:8042"
ORTHANC_USER="medilink"
ORTHANC_PASSWORD="medilink_pacs"

# 3. Backend and frontend as in the README
cd backend && npm install && npx prisma migrate deploy && npm run db:seed && npm run dev
cd frontend && npm install && npm run dev
```

No new npm packages are needed: the DICOM parser, MPR and WebGL renderer are
written in plain JavaScript.

Note: with `CDSS_URL` set, creating a study before its images are stored no
longer produces a placeholder CDSS result (the service answers 404 until the
PACS has pixels); the analysis runs when images are attached. The Phase 2 API
tests expect the stub, so run `npm test` with `CDSS_URL=""`.

## User guide

**Radiologist / admin — getting images in.** Open a study (Imaging worklist →
study). If the PACS has no images, the Phase 2 preview is shown with a banner:

* *Upload DICOM files* or *Upload folder*: send real (anonymised) DICOM files.
  They are stored in Orthanc, linked to the study and analysed by the CDSS.
* *Generate test images*: creates phantom images with this study's UIDs (CT
  chest with a nodule, MR head with a lesion, chest X-ray, knee, ultrasound).

**Clinicians — reading.**

| Action | How |
|---|---|
| Layouts | `2D` single view · `MPR` axial / coronal / sagittal + 3D · `3D` · `Compare` |
| Scroll slices | Mouse wheel, arrow keys, or the slice slider |
| Window / level | Presets (Lung, Mediastinum, Bone, Brain…), sliders, or right-drag |
| Zoom / pan | `Zoom` / `Pan` tools, Ctrl + wheel, middle-drag; *Fit* to reset |
| Rotate / flip | *Rotate 90°*, rotation slider, *Flip* |
| Enhancement | Noise reduction (median), smoothing (Gaussian), sharpening (unsharp mask) |
| MPR | `Crosshair` tool: click in one plane to move the other two |
| 3D | Drag to rotate, wheel to zoom; presets Bone, Skin & bone, Bone surface, MIP; threshold and opacity sliders |
| Measure | `Length`, `Angle` (drag one arm, click third point), `ROI` (area, mean ± SD in HU) |
| Notes | `Note` tool: type text, click the image |
| Save to record | *Save to record* stores measurements/notes made on acquired slices; *Key image* marks the slice; *Export PNG* downloads the view |
| CDSS | Side panel: prediction, measurements, guidance; click a finding to jump to it; findings are circled on the images; chest X-rays have a heat-map overlay |
| Compare | Pick any series of the patient's studies; *Link* keeps slice position, zoom/pan and window in step |

**Patients.** See their own images (2D, MPR, 3D, compare) and the signed
report. CDSS output is hidden from patients, as in Phase 2.

## Tests

```bash
cd backend && node --test test/dicom.test.js       # PACS bridge (no database needed)
cd cdss-service && python -m pytest -q               # DICOM round trip and analyzers on phantoms
```

## Changes to existing files

Only these hook points were touched, after agreement:

* `frontend/src/pages/StudyPage.jsx`: shows `StudyImaging` with the Phase 2
  `DicomViewer` as its fallback, and labels ROI/note annotations correctly in
  the annotation list.

New files: `cdss-service/`, `docker-compose.imaging.yml`,
`backend/src/modules/dicom/`, `backend/test/dicom.test.js`,
`frontend/src/lib/dicomClient.js`, `imaging/viewer/v3/`, this document and
`docs/phase3-progress-report.md`.

## Limits (honest list)

* Compressed DICOM is decoded by Orthanc's transcoding; files Orthanc cannot
  transcode will not open.
* Very large series (e.g. 512 × 512 × 600) are memory-heavy in the browser; the
  3D view downsamples to 256 voxels per axis.
* CT rules and the MR heuristics are simple, explainable methods, not validated
  clinical algorithms. The X-ray model is a published research model.
