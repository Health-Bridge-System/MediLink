# MediLink: Integrated Laboratory & Imaging System

MediLink runs a diagnostic center: patients and appointments, doctors' orders, laboratory results, medical
imaging with a PACS and a DICOM viewer, clinical decision support, radiology reports, billing with ICD-10,
reports and analytics, and HL7 exchange with the hospital EMR.

*Healthcare Information Systems course project, Team 02, Cairo University (SBME).*

## Features

| Area | What MediLink does |
|---|---|
| Access | Secure login (bcrypt, JWT), roles: Admin, Doctor, Lab technician, Radiologist, Receptionist, Patient; audit log |
| Patient portal | Self-registration, profile editing, appointment booking, full medical record, prescriptions and treatment plans, online bill payment, scan viewing |
| Appointments | Booking, check-in, cancellation; doctors see their own schedule |
| Orders & lab | Orders with ICD-10 diagnoses and priority, lab and imaging worklists, result entry with automatic flags |
| Billing | Invoice created when an order completes, ICD-10 code per line, partial payments (cash, card, insurance) |
| Reports & analytics | Patient statistics, financial insights, system performance, charts, CSV export, print to PDF |
| Imaging | Real DICOM upload to an Orthanc PACS (DICOMweb), studies linked to orders |
| DICOM viewer | Zoom, pan, rotate, invert, window/level and presets, smoothing, sharpening, noise reduction, MPR, 3D volume rendering, length/ROI/note annotations saved to the record, side-by-side compare, OHIF |
| CDSS | Lab: critical values, duplicate orders. Imaging AI: a DenseNet-121 chest X-ray classifier (18 findings) with Grad-CAM heat maps, and a U-Net (lungmask R231) lung segmentation for chest CT. Rules: emphysema index (LAA%-950) and lung nodules with Fleischner 2017 advice, image-quality checks for every study. Clinicians accept or reject every result |
| Security | Mutual-TLS HL7, authenticated PACS, API key on the CDSS, sign-in on the EMR console and OHIF; `scripts/setup-security.sh` makes the certificates and secrets |
| HL7 | v2.5.1 over MLLP with an EMR server: ADT^A04, SIU^S12, ORM^O01, ORU^R01 with ACKs, and QRY^A19, QRY^R02, SQM^S25 queries |

## Architecture

```mermaid
flowchart LR
  subgraph Clients
    W[Web app<br/>React 19 + Vite<br/>:5173]
    OH[OHIF viewer<br/>:3001]
    EC[EMR console<br/>:8090]
  end
  W -- REST/JSON + JWT --> API[MediLink API<br/>Node.js + Express 5<br/>:4000]
  API -- Prisma --> DB[(MySQL 8.4<br/>:3307)]
  API -- REST / DICOMweb --> PACS[Orthanc PACS<br/>:8042]
  API -- HTTP + API key --> CDSS[Imaging CDSS<br/>FastAPI, PyTorch AI models<br/>:8000]
  CDSS -- DICOMweb --> PACS
  API -- HL7 v2.5.1, MLLP over mutual TLS --> EMR[Hospital EMR<br/>:2575]
  EC --- EMR
  OH -- DICOMweb --> PACS
```

The backend is modular: one folder per feature (`backend/src/modules/*`), dependency injection, and an
event bus so that, for example, completing an order triggers billing, HL7 and CDSS without the modules
importing each other. See [docs/architecture.md](docs/architecture.md).

| Folder | Contents |
|---|---|
| `backend/` | Express API, Prisma schema, migrations, seed, tests |
| `frontend/` | React website |
| `imaging/viewer/` | MediLink DICOM viewer (stack, MPR, 3D, filters, annotations, compare) |
| `cdss/` | Python imaging CDSS service |
| `emr/` | Hospital EMR server: HL7 over MLLP, web console, command-line client |
| `ohif/` | OHIF viewer configuration and gateway |
| `sample-data/` | Synthetic chest CT phantoms and DICOM tools |
| `database/` | Plain-SQL schema |
| `docs/` | Documentation (below) |

## Quick start

Requirements: Docker, Node.js 20+, npm.

```bash
cp backend/.env.example backend/.env         # set JWT_SECRET
./scripts/setup-security.sh                  # certificates + random service passwords
docker compose up -d --build                 # MySQL, Orthanc, CDSS (AI), EMR, OHIF (first build downloads PyTorch, ~1 GB)
cd backend
npm install && npx prisma migrate deploy && npm run db:seed && npm run dev
cd ../frontend && npm install && npm run dev
```

Open http://localhost:5173. Demo accounts share the password `MediLink#2026`:
`admin`, `dr.salma`, `lab.mona`, `rad.youssef`, `reception.rania`, `aya.mahmoud` (patient).
`npm run db:seed` **erases** the database and recreates the demo data.

Step-by-step instructions (including Windows): [docs/phase3-runbook.md](docs/phase3-runbook.md) and the
[administrator guide](docs/user-guide-admin.md).

## Tests

```bash
cd backend && npm test        # 21 integration tests (needs the Docker services and seeded database)
cd emr && npm test            # EMR / HL7 tests, including mutual TLS
cd frontend && npm run build
```

## Documentation

| Document | For |
|---|---|
| [Patient guide](docs/user-guide-patient.md) | Patients |
| [Clinical staff guide](docs/user-guide-clinical.md) | Receptionists, doctors, lab technicians, radiologists |
| [Administrator guide](docs/user-guide-admin.md) | Installation, configuration, monitoring, backups |
| [Architecture](docs/architecture.md) | Backend design |
| [Database schema](docs/database.md) | All tables and relations |
| [REST API](docs/api.md) | Every endpoint and who may call it |
| [HL7 interface](docs/hl7.md) | Messages, segments, ACK codes, examples |
| [Imaging](imaging/README.md) | PACS, viewer and CDSS details |
| [Project management](docs/project-management.md) | Team, Agile phases, Git workflow, code style |
| [EMR server](emr/README.md) | The HL7 counterpart |

## Limitations

This is a university prototype, not a certified medical device. The AI models are published, pretrained
models that were not validated in a clinical setting here, and the rules were tested on synthetic phantoms;
all CDSS output is advice for clinicians, not a diagnosis. Online payment is simulated. The website and API
run over plain HTTP on localhost; a deployment would need HTTPS in front of them.
