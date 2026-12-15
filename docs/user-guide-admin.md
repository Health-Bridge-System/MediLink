# MediLink administrator guide

Administrators run MediLink: they install and start it, watch its health and interfaces, manage the price list,
read the reports and audit log, and fix data problems.

## 1. Install and start

Requirements: Docker (Docker Desktop on Windows/macOS), Node.js 20 or newer, npm.

```bash
git clone https://github.com/<organisation>/MediLink.git
cd MediLink
docker compose up -d --build          # MySQL, Orthanc PACS, CDSS, EMR, OHIF
cd backend
cp .env.example .env                  # then set JWT_SECRET (16+ characters)
npm install
npx prisma migrate deploy             # create the tables
npm run db:seed                       # demo data and accounts (ERASES the database)
npm run dev                           # API on http://localhost:4000/api
cd ../frontend
npm install
npm run dev                           # website on http://localhost:5173
```

| Service | Address | Container |
|---|---|---|
| Website | http://localhost:5173 | (npm) |
| API | http://localhost:4000/api | (npm) |
| MySQL | localhost:3307 | `medilink-mysql` |
| Orthanc PACS | http://localhost:8042 | `medilink-orthanc` |
| Imaging CDSS | http://localhost:8000/health | `medilink-cdss` |
| Hospital EMR (HL7) | MLLP localhost:2575, console http://localhost:8090 | `medilink-emr` |
| OHIF viewer | http://localhost:3001 | `medilink-ohif`, `medilink-ohif-gateway` |

If port 4000 is taken, set `PORT=4100` in `backend/.env` and `API_URL=http://localhost:4100` in `frontend/.env`.

## 2. Configuration (`backend/.env`)

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | MySQL connection, default `mysql://medilink:medilink_dev@localhost:3307/medilink` |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Token signing key (keep secret) and lifetime |
| `ORTHANC_URL` | PACS address |
| `CDSS_URL` | Imaging CDSS address |
| `HL7_TRANSPORT` | `mllp` (send to the EMR) or `local` (acknowledge without sending) |
| `EMR_HL7_HOST`, `EMR_HL7_PORT` | EMR address, default `localhost:2575` |
| `DEMO_MODE` | `true` shows quick sign-in buttons and lets the same test DICOM files be uploaded to several orders. **Set `false` outside demonstrations.** |

## 3. Daily checks

- **Dashboard**: open work, critical alerts, AI results awaiting review, revenue.
- **HL7 messages**: every message should be *Acked*. A *Failed* one shows the reason (e.g. EMR not reachable).
  Start the EMR (`docker compose up -d emr`) and click **Resend failed**. **EMR console ↗** opens the EMR's own view.
- **Imaging worklist**: *PACS connected* must be shown, or uploads are disabled.

## 4. Reports & analytics

**Reports** (admins only) covers a period you choose (30 days, 90 days, 12 months or exact dates):

- **Patient statistics**: registered and new patients, sex and age groups, appointments by status, completion and no-show rates.
- **Financial insights**: invoiced, collected, collection rate, outstanding balance; per month; by department
  (lab / radiology); by payment method; top services; **revenue by ICD-10 diagnosis**.
- **System performance**: lab and imaging turnaround times, CDSS acceptance rate and alerts, HL7 delivery rate, busiest hours.

Each table has a **CSV** button; **Print / PDF** prints the whole report.

## 5. Price list and catalogue

Tests and scans (name, type, modality, price, units and normal ranges) are managed through the services API
(`POST /api/services`, `PATCH /api/services/:id`). Price changes affect new invoices only; old invoices keep their prices.

## 6. Audit log

**Audit log** lists every sign-in and every create, update and delete, with who, when, which record and from which address.
Use it to answer "who changed this record?".

## 7. Fixing problems

| Problem | What to do |
|---|---|
| Wrong images uploaded to an order | Open the study, **Remove study** (admins only, not after the report is signed). The images are deleted from the PACS and the order returns to the worklist. |
| "This DICOM study is already linked to another order" | The same exam can belong to one order only. In demo mode MediLink makes a copy automatically; otherwise use `sample-data/copy_with_new_uids.py`. |
| EMR was reset or is new | **HL7 messages → Replay all to EMR** sends the whole history again. |
| OHIF shows a black image | Scroll to the middle slices; the first slices of a head MRI are nearly empty. Press Ctrl+Shift+R after an OHIF update. |
| CDSS not available | `docker compose up -d cdss`; then **Run analysis again** on the study. |

## 8. Backups

```bash
docker exec medilink-mysql mysqldump -uroot -pmedilink_root medilink > backup-$(date +%F).sql   # database
docker run --rm -v medilink-repo_medilink-orthanc:/d -v "$PWD":/b alpine tar czf /b/orthanc-$(date +%F).tgz -C /d .  # images
```

Restore the database with `docker exec -i medilink-mysql mysql -uroot -pmedilink_root medilink < backup.sql`.
Backup files are ignored by Git (`backup-*.sql`) and must never be committed: they contain patient data.

## 9. Security notes

- Passwords are stored as bcrypt hashes; sessions use signed JWTs.
- Every API route checks the role, and patient-owned data is filtered by owner.
- Orthanc, MySQL, the CDSS and the EMR listen on 127.0.0.1 only. Do not expose them to a network without adding authentication and TLS.
- This is a university prototype, not a certified medical device.
