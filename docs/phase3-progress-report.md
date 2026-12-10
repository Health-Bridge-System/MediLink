# MediLink — Phase 3 progress report (CDSS and DICOM system)

> Draft. The combined section describes the work on branch
> `feature/phase3-cdss-dicom`. Each member fills in their own section.

## Combined team report

**Goal of the phase:** process radiology DICOM images in a CDSS and give
clinicians an interactive DICOM viewer integrated with the patient record.

**Delivered**

| Area | Status | Notes |
|---|---|---|
| PACS (Orthanc) with Docker | Done | `docker-compose.imaging.yml`, basic auth, DICOMweb plugin |
| Backend PACS bridge `/api/dicom` | Done | Access control per patient, upload, attach, sync, demo data |
| Python CDSS service | Done | Chest X-ray DenseNet-121 + heat map; chest CT, head CT, brain MR rules with guideline text |
| CDSS results in the UI | Done | Findings on slices, measurements, guidance, heat-map overlay |
| Viewer: zoom, pan, rotate, flip, contrast | Done | |
| MPR (axial, coronal, sagittal) | Done | Linked crosshair, orientation letters |
| 3D volume rendering | Done | WebGL2 ray casting: VR, MIP, iso-surface |
| Windowing, sharpening, smoothing, noise reduction | Done | Presets per modality |
| Bonus: annotations, measurements, notes into the record | Done | Length, angle, ROI, notes, key images |
| Bonus: comparison mode | Done | Any series of the patient, synchronised |
| Documentation | Done | `docs/phase3.md`, `cdss-service/README.md` |
| Tests | Written | Backend unit test for the PACS bridge; pytest suite for the CDSS |

**Open items for Phase 4**

* Run the full demo end to end on every member's machine and record the
  results here.
* Collect a small set of public, anonymised DICOM studies (e.g. from TCIA) for
  the presentation, in addition to the synthetic phantoms.
* Presentation and prototype demo.

## Individual reports

Copy this block for each member.

### <Name> — <role>

* **Tasks this phase:**
* **Commits / PRs:**
* **What works:**
* **Problems and how they were solved:**
* **Next steps:**
