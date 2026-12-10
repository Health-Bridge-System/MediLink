# MediLink Phase 3 — Windows setup and test guide

This guide assumes the project folder is:

```text
D:\course projects\HIS\phase3\MediLink
```

It also assumes Docker Desktop is open and using Linux containers.

## 1. Apply the Phase 3 project update

1. Extract the Phase 3 ZIP.
2. Open the extracted `MediLink` folder.
3. Copy its contents into your existing `MediLink` Git working folder and choose **Replace files in destination** when Windows asks.
4. Do **not** replace or delete the existing `.git` folder. The update ZIP intentionally does not include `.git`.

No individual source-code blocks need to be pasted manually; the ZIP contains the updated files.

## 2. Create or update the backend environment file

Open CMD at the project root:

```bat
cd /d "D:\course projects\HIS\phase3\MediLink"
if not exist backend\.env copy backend\.env.example backend\.env
notepad backend\.env
```

Confirm these values are present:

```dotenv
DATABASE_URL="mysql://medilink:medilink_dev@localhost:3307/medilink"
JWT_SECRET="replace-this-with-a-random-secret-at-least-32-characters"
CORS_ORIGIN="http://localhost:5173"
ORTHANC_URL="http://localhost:8042"
ORTHANC_USERNAME=""
ORTHANC_PASSWORD=""
CDSS_URL="http://localhost:8000"
DEMO_MODE=true
```

Save and close Notepad. The example secret is adequate for a local class demo after you replace it with a long value. Do not use these local demo credentials or unauthenticated PACS settings on a public server.

## 3. Start the Docker services

From the project root, run:

```bat
docker compose up -d --build
```

This starts:
- MySQL database
- Orthanc PACS and DICOMweb plugin
- OHIF diagnostic viewer
- Python FastAPI imaging CDSS

Check the containers:

```bat
docker compose ps
```

Check PACS and CDSS:

```bat
curl.exe http://localhost:8042/system
curl.exe http://localhost:8000/health
```

The CDSS health response should include `"pacs_connected": true`. The Orthanc page is also available at:

```text
http://localhost:8042
```

OHIF is available at:

```text
http://localhost:3001
```

## 4. Prepare the Phase 2 database safely

First, make a backup before changing the imaging demo records:

```bat
docker compose exec -T mysql mysqldump -umedilink -pmedilink_dev medilink > backup-before-phase3.sql
```

Then apply the existing database migrations from the backend folder:

```bat
cd backend
npm ci
npx prisma generate
npm run db:deploy
```

### If this is an existing Phase 2 database

The earlier seed data included fake imaging studies, placeholder series and demo disease predictions. Those records cannot be opened by the real PACS. Remove only the old imaging demo records and reopen radiology worklist items:

```bat
cd ..
docker compose exec -T mysql mysql -umedilink -pmedilink_dev medilink < database\phase3-remove-synthetic-imaging.sql
```

This cleanup deletes existing imaging studies, imaging series, radiology reports, imaging annotations and imaging CDSS results. It keeps patients, accounts, orders, laboratory results, lab alerts, appointments and billing. Radiology items that were in progress are reopened; already ordered items stay open, while previously completed items stay completed to avoid changing existing invoices.

Run this cleanup once, before testing the new DICOM workflow.

### If the database is completely empty

After `npm run db:deploy`, seed the demo data once:

```bat
npm run db:seed
```

The updated seed script creates open radiology worklist items but does not create fake DICOM studies or fake imaging AI predictions.

**Warning:** `npm run db:seed` wipes and rebuilds the demo database. Do not run it on a database containing data you want to keep.

## 5. Start the backend

In the first CMD window:

```bat
cd /d "D:\course projects\HIS\phase3\MediLink\backend"
npm run dev
```

Leave this window open. The API should listen on:

```text
http://localhost:4000/api
```

If the backend reports that MySQL is unavailable, check that the `mysql` container is healthy and that the `DATABASE_URL` port is `3307`.

## 6. Start the website

Open a second CMD window:

```bat
cd /d "D:\course projects\HIS\phase3\MediLink\frontend"
npm ci
npm run build
npm run dev
```

Open:

```text
http://localhost:5173
```

For demo data, the shared password is:

```text
MediLink#2026
```

Example accounts:
- Radiologist: `rad.youssef`
- Doctor: `dr.nour`
- Administrator: `admin`

If those accounts do not exist, the database has not been seeded. Only seed if the database is empty or you are willing to rebuild its demo data.

## 7. Test the real DICOM and PACS workflow

### A. Create or find an open radiology order

- Sign in as `dr.nour`.
- Open **Diagnostic orders**.
- If there is no open radiology order, click **New order**.
- Select a patient and the **CT Chest** service for the included CT phantom test. For real DICOM data, choose an order whose modality matches the uploaded study.
- Save the order.
- Sign out and sign in as `rad.youssef`.

### B. Upload actual DICOM instances

- Open **Imaging worklist**.
- Confirm that the status at the top says **PACS connected**.
- Find the open radiology order.
- Click **Upload DICOM**.
- For a software smoke test, browse to `sample-data\ct-phantom` and select all sixteen `.dcm` files.
- Upload files from **one DICOM study only**. Do not select files from different studies and do not upload a ZIP file.

MediLink sends each file to Orthanc. After upload, the backend reads the real Study UID, Series UIDs, modality and instance counts from PACS, links the study to the selected order, and starts the Python quality checks. The study page opens after the upload is finalized.

### C. Use the MediLink viewer

The study page opens the MediLink viewer, which loads the series from the PACS as a volume:

- **Stack:** scroll, zoom, pan, rotate, invert, window/level presets, and Smooth / Sharpen / Noise reduction filters.
- **MPR:** axial, coronal and sagittal planes with a linked crosshair.
- **3D:** volume rendering (MIP, bone, lungs); drag to rotate.
- **Compare:** another study of the same patient side by side with linked scrolling.
- **Length, ROI and Note** tools save annotations to the patient record.

For a full test, upload `sample-data\chest-ct-baseline` to one **CT Chest** order and `sample-data\chest-ct-followup` to a second **CT Chest** order for the same patient.

### C2. Use the OHIF viewer (optional)

On the study page, the embedded OHIF viewer should load the images from Orthanc through DICOMweb. Try:
- Window/level (contrast and brightness)
- Zoom and pan
- Scroll through the stack
- Rotate and invert
- Length/angle/ROI measurements and annotations
- Cine playback when supported by the study
- MPR/3D when the uploaded study contains suitable multi-slice volumetric data

You can open the viewer separately using **Open full viewer**. OHIF's tools and layout depend on the modality and the data available in the uploaded study. Viewer measurements and annotations are available in OHIF, but they are not currently synchronized into MediLink's separate annotation table.

### D. Test the imaging CDSS

After upload, look at **Clinical decision support** on the study page, or open the **Clinical decision support** page and select **Imaging quality checks**.

The Python service retrieves the stored DICOM study from Orthanc and checks:
- Required DICOM identifiers and metadata
- DICOM PatientID versus the selected MediLink patient's national ID
- Modality consistency with the ordered service
- Pixel-data presence and whether the configured decoder can read it
- Basic pixel intensity range and image dimensions

The included CT phantom has the test PatientID `ML-TEST-001`, so a patient-ID mismatch warning is expected when it is linked to a seeded demo patient. This is intentional test data. Verify the warning, but do not interpret the phantom as a clinical image or issue a real clinical report from it.

### E. Test the existing lab CDSS

Open **Clinical decision support → Lab alerts**. The existing lab rules continue to flag critical and abnormal results and possible duplicate orders. These rules are separate from the Python imaging quality checks.

## 8. What the Phase 3 workflow does

1. A doctor places a radiology order for a patient.
2. The order item appears in the radiologist's imaging worklist.
3. The radiologist uploads DICOM instances for that order.
4. Orthanc stores the original DICOM files and exposes them through DICOMweb.
5. MediLink reads the PACS metadata and creates the database study/series records using the actual UIDs.
6. Python CDSS retrieves the study from PACS and records explainable technical quality checks in MediLink.
7. A clinician reviews/acknowledges or rejects the CDSS review.
8. The radiologist interprets the images in OHIF, writes the report and signs it.
9. The existing order workflow marks the radiology item complete; patients see only final reports.

## 9. Useful checks and troubleshooting

### View container logs

```bat
docker compose logs -f orthanc ohif ohif-gateway cdss
```

Press `Ctrl+C` to stop following logs; this does not stop the containers.

### PACS says offline

```bat
docker compose ps
docker compose logs --tail=100 orthanc
docker compose restart orthanc
```

Then test `curl.exe http://localhost:8042/system` again.

### CDSS is unavailable or no quality result appears

```bat
docker compose logs --tail=100 cdss
curl.exe http://localhost:8000/health
```

Confirm `CDSS_URL="http://localhost:8000"` in `backend\.env`, then restart the backend after changing `.env`.

### OHIF is blank or cannot load images

```bat
docker compose logs --tail=100 ohif
docker compose restart ohif
```

Confirm that `http://localhost:3001` opens and that Orthanc is running. The OHIF nginx container proxies `/dicom-web/` and `/wado` to Orthanc to keep the browser requests on the same origin.

### Backend cannot reach Orthanc

Confirm `ORTHANC_URL="http://localhost:8042"` in `backend\.env`. The Node backend is started directly on Windows, so it must use `localhost`, not the Docker service name `orthanc`.

### Port is already in use

Check a port in CMD, for example:

```bat
netstat -ano | findstr :8042
```

Stop the other application using that port, or change the host-side port mapping in `docker-compose.yml` and update `ORTHANC_URL` / `VITE_OHIF_URL` as appropriate.

## 10. Stop the local stack

To stop containers while preserving database and PACS data:

```bat
docker compose down
```

Do **not** use `docker compose down -v` unless you intentionally want to delete the MySQL and Orthanc data volumes.

## Important clinical limitation

The imaging CDSS in this package is an explainable technical quality-control service. It is not a disease-classification AI model and it does not diagnose or rule out pathology. A validated diagnostic AI model would require an appropriate pretrained model, labelled representative data, external validation and clinical/regulatory review. The radiologist must interpret the study and sign the clinical report.
