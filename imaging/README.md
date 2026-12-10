# MediLink DICOM imaging

## How images flow

1. A radiologist uploads real DICOM files on an imaging order. The backend sends each file to the **Orthanc PACS** and links the study to the order using the real Study and Series UIDs.
2. The **Python CDSS service** (`cdss/`) reads the study from Orthanc with pydicom, runs image quality checks and, for chest CT, the guideline rules below.
3. The **MediLink viewer** (`imaging/viewer/`) loads each series as a Hounsfield-unit volume through `GET /api/imaging/series/:id/volume`, which the CDSS service builds from the PACS.
4. **OHIF** remains available as a second viewer (`Open in OHIF` on the study page, `http://localhost:3001`).

## MediLink viewer

| Mode | What it does |
|---|---|
| Stack | Scroll slices, zoom, pan, rotate 90°, invert, window/level (drag or presets: lung, soft tissue, bone, brain) |
| Filters | Smooth (Gaussian), Sharpen (Laplacian), Noise reduction (3×3 median) |
| MPR | Axial, coronal and sagittal planes linked by a crosshair (click any plane to move the others) |
| 3D | CPU ray-cast volume rendering: maximum intensity projection, bone/soft tissue, airways/lungs; drag to rotate |
| Compare | Side-by-side with another study of the same patient, with linked scrolling (e.g. baseline vs follow-up, CT vs MRI) |
| Annotations | Length (mm), ROI (mean HU, area), and text notes are saved to the patient record (`annotation` table) and shown on the slice |
| CDSS markers | Nodules found by the CDSS are circled on their slices |

Files: `volume.js` (slicing, filters, window/level, rendering), `Viewport.jsx` (one image panel and its mouse tools), `MedilinkViewer.jsx` (modes, toolbar, compare, annotation list).

## Chest CT decision support

`cdss/ct_analysis.py` segments the lungs by Hounsfield thresholds and applies:

- **Emphysema index (LAA%-950):** share of lung voxels below -950 HU; 5% or more is reported as an emphysema pattern.
- **Lung nodules:** compact solid structures 3–30 mm inside the lungs (long thin vessels are excluded by a shape test), measured by equivalent-sphere diameter and mapped to the **Fleischner Society 2017** follow-up advice.

Other modalities receive quality checks only. Results are decision support for the radiologist, not a diagnosis.

## Test data

`sample-data/chest-ct-baseline` and `sample-data/chest-ct-followup` are synthetic chest CT phantoms (80 slices) made by `sample-data/generate_chest_ct.py`. The nodule grows from 7 mm to 11 mm between them, which demonstrates the CDSS and compare mode. `sample-data/ct-phantom` is a small 16-slice test series without lungs.
