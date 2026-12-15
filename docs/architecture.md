# MediLink architecture (backend)

The backend follows a NestJS-style layout on top of Express, with three rules
that keep modules **loosely coupled**, so each team member can build their part
without editing anyone else's files.

## 1. One folder per feature

```
backend/src/modules/<name>/
  <name>.module.js       wiring: providers, event listeners, routes
  <name>.controller.js   HTTP in/out only (req → service → res)
  <name>.service.js      business rules + database access
  dto/*.dto.js           Zod schemas for request validation
```

`app.module.js` loads every `modules/*/*.module.js` automatically.
**Adding a module never means editing a shared file.**

## 2. Dependency injection (no `new` across modules)

`core/container.js` is a small DI container. Shared infrastructure is
registered once in `app.module.js` (`prisma`, `events`, `config`); each
module registers its own services:

```js
export default defineModule({
  name: 'orders',
  path: '/orders',
  providers: {
    ordersService: (c) => new OrdersService({ prisma: c.resolve('prisma'), events: c.resolve('events') }),
  },
  routes: (r, c) => { /* ... */ },
});
```

Services receive what they need through the constructor, so they can be tested
with fakes and swapped without touching callers.

## 3. Modules talk through events, not imports

A module announces what happened; other modules react. The publisher does not
know who listens. All event names and payloads live in `core/events.js`, the
only contract modules share.

| Event | Published by | Listened to by |
|---|---|---|
| `patient.registered` | auth, patients | hl7 (ADT^A04) |
| `appointment.booked` | appointments | hl7 (SIU^S12) |
| `order.placed` | orders | cdss (duplicate check), hl7 (ORM^O01) |
| `lab.results-recorded` | results | cdss (critical-value rules), hl7 (ORU^R01) |
| `imaging.study-stored` | imaging | cdss (imaging model) |
| `imaging.report-signed` | imaging | hl7 (ORU^R01) |
| `order-item.changed` | results, imaging | orders (recompute status) |
| `order.completed` | orders | billing (create invoice) |
| `audit.record` | every controller | audit (store entry) |

Example: when the last test of an order is done, the flow is
`results → order-item.changed → orders → order.completed → billing`,
and none of these modules imports another.

## SOLID in this codebase

| Principle | Where |
|---|---|
| **S**ingle responsibility | Controller = HTTP, service = rules, DTO = validation, module = wiring |
| **O**pen/closed | New behaviour = new listener or new module; existing modules stay unchanged |
| **L**iskov substitution | Any object with the same methods can replace a service (tests, `Hl7Service.transmit`) |
| **I**nterface segregation | Each service gets only the dependencies it needs (`{ prisma }`, `{ prisma, events }`) |
| **D**ependency inversion | Modules depend on container names and event names, not on each other's classes |

## Shared code (`common/`)

Guards (`JwtAuthGuard`, `Roles`), the Zod `validate()` pipe, the central error
filter, HTTP exceptions, the `audit()` helper and lab reference ranges. These
are infrastructure every module may import; they never import a module.


## Phase 3: real DICOM, PACS and imaging CDSS

The imaging module now depends on an `OrthancClient` through dependency injection. A radiologist uploads raw DICOM instances through the authenticated MediLink API; the API forwards them to Orthanc's `/instances` endpoint. Once the upload batch is finalized, the service reads the Orthanc study and series metadata and persists the actual DICOM UIDs and instance counts in `imaging_study` and `imaging_series`.

Orthanc provides the PACS storage and DICOMweb endpoints. The study page uses MediLink's own viewer (`imaging/viewer/`): it loads each series once as a 16-bit volume in Hounsfield units (`GET /imaging/series/:id/volume`, prepared by the Python service) and does stack viewing, filters, MPR, CPU volume rendering, annotations and comparison in the browser. OHIF runs in a separate container as a second viewer; its nginx gateway proxies `/dicom-web/` and `/wado` to Orthanc so the browser avoids cross-origin requests.

The imaging CDSS listener calls the Python FastAPI service. Python retrieves the study from Orthanc and runs quality checks on every study (identifiers, patient-ID consistency, modality, pixel decoding, intensity range). For chest CT it also applies guideline rules (`cdss/ct_analysis.py`): lung segmentation by HU thresholds, the emphysema index LAA%-950 (5% threshold) and solid nodule detection (3–30 mm, compactness filter against vessels) with Fleischner Society 2017 follow-up advice. The result is saved in `cdss_result` and must be accepted or rejected by a clinician; it is decision support, not a diagnosis. The existing JavaScript lab rules remain responsible for abnormal/critical laboratory alerts and duplicate-order warnings.

## Phase 4: HL7 integration, analytics and the patient portal

**HL7 over MLLP.** The `hl7` module listens to clinical events (patient registered, appointment booked,
order placed, results recorded, report signed), builds the HL7 v2.5.1 message (`hl7.builder.js`) and sends it
to the EMR over MLLP (`mllp.client.js`). Every message and the EMR's reply are stored in `hl7_message`; a message
that is not acknowledged with `AA` is marked `FAILED` and can be resent. The same module sends queries
(QRY^A19, QRY^R02, SQM^S25) and parses the replies for the patient page. No other module calls the HL7 module:
they only emit events, so the EMR can be down without breaking registration, ordering or billing.

**EMR server (`emr/`).** A separate process, so the exchange is between two real systems over TCP. It stores what it
receives in a JSON file and answers ACKs and queries. Details in [hl7.md](hl7.md).

**Reports.** `ReportsService.analytics` builds the report for a date range with aggregate queries over the existing
tables (no report tables): patients, appointments, invoices, payments, invoice items with ICD-10 codes, order items,
CDSS results and HL7 messages. Only administrators may call it.

**Patient portal rules.** Ownership is enforced in the services, not only in the UI: a patient can read and pay
only their own invoices (card only), and can change only their phone, email and address.

## Security and AI (final release)

**Service security.** The API is the only component that holds all service credentials. It signs in to Orthanc
with a service account, sends an API key to the CDSS, and opens HL7 connections with a client certificate
(mutual TLS). The CDSS uses its own Orthanc credentials; the OHIF gateway signs viewers in and adds the Orthanc
credentials server-side. Secrets come from environment variables made by `scripts/setup-security.sh`, and the
API refuses to start without a CDSS key (validated with Zod at start-up, like every other setting).

**AI models.** The CDSS loads two pretrained PyTorch models at start-up; their weights are stored in the image at
build time, so no internet is needed while running. `xray_ai.py` runs the TorchXRayVision DenseNet-121 on
CR/DX studies and computes a Grad-CAM map for the top finding. `lung_ai.py` runs the lungmask R231 U-Net on
chest CT volumes; `ct_analysis.py` then applies the existing rules inside the AI mask and reports the agreement
with the threshold mask. If a model cannot load (`CDSS_AI_ENABLED=false`, missing weights), the service falls
back to the rules and says so in the result's limitations, so AI is an addition and never a single point of failure.
