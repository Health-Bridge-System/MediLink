# MediLink — Integrated Laboratory & Imaging System

MediLink connects patient records, appointments, diagnostic orders, laboratory results, medical imaging, reports, billing and clinical decision support.

## Technology

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite, React Router |
| Backend | Node.js, Express 5, Zod, JWT |
| Database | MySQL 8.4, Prisma 6 |
| PACS | Orthanc with DICOMweb |
| DICOM viewer | OHIF Viewer 3.9.2 |
| Imaging CDSS | Python, FastAPI, pydicom and NumPy |

## Phase 3 status

- Real DICOM instances are uploaded from the imaging worklist to Orthanc. The old generated canvas images and placeholder series acquisition have been removed.
- Study and series UIDs, modality, descriptions and instance counts are read from PACS metadata and linked to the selected MediLink order.
- OHIF opens the real study through DICOMweb. Its standard viewer tools include window/level, zoom, pan, stack scrolling, rotation, inversion, measurements, annotations and cine. MPR/3D tools depend on the uploaded study containing suitable volumetric data. OHIF viewer annotations are not yet synchronized to MediLink's separate annotation table.
- The Python CDSS checks DICOM identifiers, patient-ID consistency, modality consistency, pixel-data availability/decoding and basic pixel-intensity range. It is explainable technical quality control, not an AI disease classifier or diagnosis.
- Existing lab CDSS rules remain active for critical/abnormal results and possible duplicate orders.
- The test-only CT phantom in `sample-data/` is synthetic software test data; it is not loaded into the website automatically and must not be used for clinical interpretation.

## Start here

Follow the Windows command-by-command instructions in [docs/phase3-runbook.md](docs/phase3-runbook.md).

Requirements:
- Docker Desktop running (Linux containers).
- Node.js 20+ (Node 22 recommended).
- npm.
- Windows CMD or PowerShell.

The local development stack uses:
- Web app: http://localhost:5173
- API: http://localhost:4000/api
- OHIF viewer: http://localhost:3001
- Orthanc PACS REST / Explorer: http://localhost:8042
- Python CDSS health: http://localhost:8000/health
- MySQL: localhost:3307

## Demo accounts

The seed script creates demo accounts with the shared password `MediLink#2026`. Examples:
- Radiologist: `rad.youssef`
- Doctor: `dr.nour`
- Administrator: `admin`

**Important:** `npm run db:seed` clears and recreates the demo database. Do not run it against data you need to keep. For an existing Phase 2 database, use the one-time cleanup instructions in the Phase 3 runbook instead.

## Project structure

```text
MediLink/
├── backend/                 Express API, Prisma schema, migrations and seed
├── frontend/                React website
├── imaging/viewer/          OHIF iframe integration
├── cdss/                    Python DICOM quality-control service
├── ohif/                    OHIF DICOMweb and nginx configuration
├── sample-data/              Test-only DICOM CT phantom
├── database/                 SQL schema and Phase 3 cleanup script
├── docs/                     Architecture and Phase 3 runbook
└── docker-compose.yml
```

## Clinical and deployment limitations

This is a university project/demo configuration, not a production medical deployment. Orthanc is configured without authentication but its host ports are bound to `127.0.0.1`; do not expose these ports to a network. The demo JWT account mode should be disabled outside local demonstrations. The imaging CDSS is limited to technical DICOM quality checks; it does not provide disease predictions. A real diagnostic AI model would require an appropriate validated model, representative labelled data, external validation, clinical governance and regulatory review. The radiologist remains responsible for image interpretation and the signed report.

HL7 messages are still handled by the existing project workflow/EMR simulator; this Phase 3 package does not add a live hospital MLLP connection.
