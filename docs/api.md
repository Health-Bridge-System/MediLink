# MediLink REST API

Base URL: `http://localhost:4000/api` (the `PORT` in `backend/.env`). Requests and responses are JSON.

**Authentication.** `POST /auth/login` returns a JWT. Send it on every other call as
`Authorization: Bearer <token>`. Tokens expire after `JWT_EXPIRES_IN` (default 8 hours).

**Roles.** `ADMIN`, `DOCTOR`, `LAB_TECH`, `RADIOLOGIST`, `RECEPTIONIST` (the staff roles) and `PATIENT`.
Where a route lists no role, any signed-in user may call it, but the service still checks ownership:
a patient only ever receives their own records, and a doctor only their own appointments.

**Errors.** Every error has the same shape:

```json
{ "statusCode": 400, "message": "Invalid request body", "details": [{ "path": "nationalId", "message": "National ID must be 14 digits" }] }
```

`400` invalid input (with per-field `details`), `401` not signed in, `403` wrong role or not your record,
`404` not found, `409` conflict (e.g. duplicate national ID), `503` a dependency (PACS, CDSS, EMR) is down.

**Lists** accept `page` and `pageSize` and return `{ items, total, page, pageSize }`.

## Auth

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/auth/login` | public | `{ username, password }` → `{ token, user }` |
| POST | `/auth/register` | public | Patient self-registration (creates patient + account) |
| GET | `/auth/me` | signed in | The current user |
| GET | `/auth/demo-accounts` | public, demo mode | Quick sign-in list (only when `DEMO_MODE=true`) |
| POST | `/auth/demo-login` | public, demo mode | Sign in as a demo user by username |

## Patients

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/patients?search=` | staff | Search patients by name, national ID or phone |
| POST | `/patients` | receptionist, admin, doctor | Register a patient (sends HL7 ADT^A04) |
| GET | `/patients/:id` | staff, the patient | Patient profile |
| GET | `/patients/:id/history` | staff, the patient | Full record: orders, results, diagnoses, prescriptions, appointments, invoices |
| PATCH | `/patients/:id` | admin, receptionist, doctor, the patient | Update details (a patient can change phone, email and address only) |

## Appointments

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/appointments?status=` | signed in | Appointments (patients see theirs, doctors their own) |
| POST | `/appointments` | patient, receptionist, admin, doctor | Book (sends HL7 SIU^S12) |
| PATCH | `/appointments/:id/status` | signed in | Check in, complete, cancel, mark no-show |

## Orders, results and diagnoses

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/orders` | doctor | Order lab tests and/or scans, with ICD-10 diagnoses (sends ORM^O01) |
| GET | `/orders` | signed in | Orders (filtered by role) |
| GET | `/orders/:id` | signed in | One order with items, results, invoice |
| GET | `/orders/worklist?type=LAB\|RADIOLOGY` | clinical staff, admin | Department worklist |
| PATCH | `/orders/items/:id/start` | lab tech, radiologist | Start work on a test |
| PATCH | `/orders/:id/cancel` | doctor, admin | Cancel an order |
| POST | `/results/items/:id` | lab tech | Enter lab values (runs lab CDSS, sends ORU^R01) |
| POST | `/diagnoses` | doctor | Add an ICD-10 diagnosis |
| POST | `/prescriptions` | doctor | Prescription: medications + treatment plan |
| GET | `/services` | signed in | Test and scan catalogue with prices |
| POST, PATCH | `/services`, `/services/:id` | admin | Manage the catalogue |
| GET | `/staff` | signed in | Staff directory |

## Imaging (DICOM)

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/imaging/pacs/status` | radiologist, doctor, admin | Is Orthanc reachable |
| POST | `/imaging/orders/:itemId/instances` | radiologist | Upload one DICOM file (raw body `application/dicom`) to the PACS |
| POST | `/imaging/orders/:itemId/finalize` | radiologist | Link the uploaded study to the order and run the imaging CDSS |
| GET | `/imaging/studies?patientId=` | radiologist, doctor, admin | Studies (used by the compare view) |
| GET | `/imaging/studies/:id` | staff, the patient | Study with series, CDSS results, report, annotations |
| GET | `/imaging/series/:id/volume` | staff, the patient | The series as an Int16 volume in Hounsfield units; geometry in the `X-Volume-Meta` header |
| POST | `/imaging/studies/:id/analyze` | radiologist, doctor | Run the CDSS again |
| PUT | `/imaging/studies/:id/report` | radiologist | Save a draft or sign the report (signing sends ORU^R01 and bills the order) |
| POST | `/imaging/series/:id/annotations` | radiologist, doctor | Save a length, ROI or note |
| DELETE | `/imaging/annotations/:id` | the author | Delete an annotation |
| DELETE | `/imaging/studies/:id` | admin | Remove an unsigned study from MediLink and the PACS, reopening the order |

## Decision support

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/cdss/alerts` | staff | Lab alerts (critical values, duplicate orders) |
| GET | `/cdss/results` | staff | Imaging CDSS results |
| PATCH | `/cdss/results/:id/review` | doctor, radiologist | Accept or reject a CDSS result |

## Billing

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/invoices` | admin, receptionist | All invoices |
| GET | `/invoices/:id` | admin, receptionist, the patient | One invoice with items (with ICD-10 codes) and payments |
| POST | `/invoices/:id/payments` | admin, receptionist, the patient | Record a payment (patients pay online, card only) |

## HL7 and the EMR

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/hl7/messages?messageType=` | admin, doctor | Message log |
| GET | `/hl7/messages/:id` | admin, doctor | One message |
| GET | `/hl7/emr/patients/:id` | admin, doctor | Query the EMR (QRY^A19, QRY^R02, SQM^S25) |
| POST | `/hl7/messages/:id/resend` | admin | Resend a failed message |
| POST | `/hl7/resend-failed` | admin | Resend every failed message |
| POST | `/hl7/replay` | admin | Send all clinical messages again (fills a new EMR) |

## Reports, audit and system

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/reports/dashboard?days=` | staff | Dashboard figures (finance only for admins) |
| GET | `/reports/analytics?from=&to=` | admin | Patient statistics, financial insights, system performance |
| GET | `/audit` | admin | Audit log of sign-ins and record changes |
| GET | `/system/health` | public | API and database health |

The CDSS service has its own small API (`cdss/app.py`, port 8000): `GET /health` (open), `POST /analyze` and
`GET /volume` (both need the `X-API-Key` header). The EMR has an HTTP API on port 8090 (`/api/records`,
`/api/messages` need the console sign-in; `/api/health` is open); see `emr/README.md`.
