# MediLink CDSS service (Python)

FastAPI service that reads DICOM studies from the Orthanc PACS and returns
decision support for the radiologist. The backend calls it through the existing
contract in `backend/src/modules/cdss/cdss.client.js` (`POST /analyze`).

| Endpoint | Purpose |
|---|---|
| `GET /health` | Service and PACS status |
| `POST /analyze` | `{ study_id, dicom_study_uid, modality }` → `{ model, prediction, confidence, scores, heatmap_path }` |
| `GET /analyses/{study_uid}` | Full output of the last analysis: measurements, findings placed on slices, guidance |
| `GET /heatmaps/{name}` | Saliency heat map PNG (chest X-ray) |
| `POST /demo/studies` | Writes synthetic DICOM series with given UIDs into Orthanc (demo data, no patients) |

## Analyzers

| Study | Method | Output |
|---|---|---|
| Chest X-ray (CR/DX, chest) | TorchXRayVision DenseNet-121 (`densenet121-res224-all`) + gradient saliency | Pneumonia, effusion, cardiomegaly, nodule, consolidation, atelectasis, pneumothorax probabilities; heat map |
| Chest CT | Rules on Hounsfield units: lung segmentation, LAA-950 emphysema index (≥ 6 %), nodule detection with Fleischner 2017 follow-up, consolidation fraction | Measurements, nodules located on slices, guidance |
| Head CT | Hyperdense (50–90 HU) clusters inside the brain | Possible haemorrhage volume |
| Brain MR (T2/FLAIR) | Robust z-score hyperintensity clusters | Mass lesion / white-matter hyperintensity |
| Other (knee X-ray, US, abdomen CT …) | — | `Not analysed`, with the reason (the service never guesses) |

All outputs are decision support only and must be confirmed by a radiologist.
The synthetic phantoms exist to exercise the pipeline; model scores on them are
not meaningful.

## Run

With Docker (recommended), from the repository root:

```bash
docker compose -f docker-compose.yml -f docker-compose.imaging.yml up -d --build
```

Locally (Python 3.11):

```bash
cd cdss-service
python -m venv .venv && .venv\Scripts\activate        # Windows
pip install --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.txt
set ORTHANC_USER=medilink& set ORTHANC_PASSWORD=medilink_pacs
uvicorn app.main:app --port 8000
python -m pytest -q                                     # tests, no PACS needed
```

| Variable | Default | |
|---|---|---|
| `ORTHANC_URL` | `http://localhost:8042` | PACS REST API |
| `ORTHANC_USER` / `ORTHANC_PASSWORD` | empty | Basic auth for Orthanc |
| `CDSS_DATA_DIR` | `./data` | Heat maps and saved analyses |
| `CDSS_ENABLE_XRAY_MODEL` | `1` | `0` skips PyTorch (X-rays then return `Not analysed`) |

The first chest X-ray analysis downloads the model weights (about 30 MB) into
`$HOME/.torchxrayvision`.
