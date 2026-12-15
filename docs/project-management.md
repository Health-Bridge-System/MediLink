# Project management and collaboration

## Team and responsibilities

| Member | Main responsibility |
|---|---|
| Mohamed Ashraf | Team lead, backend architecture and API, integration, HL7 |
| Mohamed Hamdy | Database design (ERD, Prisma schema, migrations, seed data) |
| Fady Osama | CDSS user interface, decision-support pages |
| Ekram Ahmed | DICOM viewer (stack, MPR, 3D, compare, annotations) |
| Zeyad Ashraf | PACS (Orthanc) integration and the Python imaging CDSS |

## Methodology

We worked in an **Agile, phase-based** way that follows the course deadlines:

| Phase | Deadline | Delivered |
|---|---|---|
| 0 | Week 4 | System choice (MediLink lab and imaging center), tools, roles, repository, code style |
| 1 | Week 7 | Task division, ERD, feature list |
| 2 | Week 10 | Healthcare system: auth and roles, patients, appointments, orders, lab results, billing with ICD-10, dashboard, HL7 messages |
| 3 | Week 12 | PACS, DICOM upload, imaging CDSS, DICOM viewer (MPR, 3D, filters, annotations, compare) |
| 4 | Week 13 | HL7 over MLLP with an EMR server, reports and analytics, patient portal payments and prescriptions, documentation, presentation |

Each phase was one sprint:

1. **Planning**: split the phase deliverable into tasks per member (feature list in `docs/phase2-plan.md`).
2. **Work** on a feature branch.
3. **Integrate**: merge into `develop`, run the tests and the demo flow, then merge into `main`.
4. **Demo and report**: a progress report per member and a combined team report at the end of each phase.

## Version control (Git and GitHub)

- `main`: always working, used for the phase demos.
- `develop`: integration branch; features are merged here first, then into `main`.
- `feature/<area>`: one branch per piece of work, e.g. `feature/backend`, `feature/database`, `feature/frontend`, `feature/viewer`, `feature/phase3-cdss-dicom`.

**Commit messages** follow Conventional Commits: `type(scope): summary`, for example
`feat(hl7): real HL7 v2.5.1 exchange with a hospital EMR over MLLP`, `fix(imaging): …`, `test: …`, `chore: …`.

**Never committed:** `.env` files (secrets), database dumps (`backup-*.sql`), `node_modules`, uploaded images,
the EMR data file. These are listed in `.gitignore`.

## Code style

- JavaScript (backend, frontend, EMR): ES modules, 2-space indentation, single quotes, semicolons, `camelCase`
  for variables and functions, `PascalCase` for classes and React components; one feature per folder.
- Python (CDSS): PEP 8, small functions with docstrings.
- SQL / Prisma: `snake_case` table and column names, `<table>_id` primary keys.
- Input is validated at the edge with Zod (backend) and the same rules in the forms (frontend).
- Comments explain *why*, not *what*.

## Quality

| Check | How |
|---|---|
| Backend tests | `cd backend && npm test`: 21 integration tests against the real API and database (auth, access rules, lab and imaging workflows, HL7 with the EMR, reports, patient portal) |
| EMR tests | `cd emr && npm test`: message handling, ACK codes, queries, a real MLLP round trip |
| Frontend | `npm run build` must pass; features are checked in the browser before merging |
| Security | Role checks on every route; patient data filtered by owner; audit log; secrets only in `.env` |

## Tools

| Purpose | Tool |
|---|---|
| Code hosting, branches, reviews | Git, GitHub |
| Containers | Docker, Docker Compose |
| API testing | Built-in Node test runner, curl |
| Database | Prisma (migrations, Prisma Studio), MySQL in Docker |
| Diagrams | Mermaid (in the docs), the ERD PDF |
| Reports | Generated PDFs per phase (`Phase2-Reports`, `Phase3-Reports`) |
