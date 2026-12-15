# Hospital EMR (HL7 v2.5.1 over MLLP)

A small, separate EMR server that MediLink exchanges HL7 messages with. It has no
dependencies besides Node.js and keeps its records in `data/emr.json`.

| Port | What |
|---|---|
| 2575 (TCP) | HL7 listener using MLLP framing (`<VT> message <FS><CR>`) |
| 8090 (HTTP) | Web console: patients, appointments, orders, results and the message log |

## Messages it understands

| Incoming | Meaning | Reply |
|---|---|---|
| ADT^A04, ADT^A08, ADT^A01 | Register / update a patient (PID) | ACK (MSA AA) |
| SIU^S12, S14, S15 | Appointment booked / changed / cancelled (SCH, AIS) | ACK |
| ORM^O01 | New order (ORC, OBR) | ACK |
| ORU^R01 | Results or signed report (OBR, OBX) | ACK |
| QRY^A19 | Patient demographics query (QRD-8 = MRN) | ADR^A19 (PID, PV1) |
| QRY^R02 | Results query | ORF^R04 (OBR, OBX) |
| SQM^S25 | Appointments query | SQR^S25 (SCH, AIS) |

Acknowledgement codes: **AA** accepted, **AE** error in the content (e.g. missing PID),
**AR** rejected (unsupported type or version, or no control ID). Query replies carry
`QAK|tag|OK` when the patient exists and `QAK|tag|NF` when not.

## Run

```bash
docker compose up -d emr          # from the repository root
npm start                          # or locally, from this folder
npm test                           # unit tests + a real MLLP round trip
```

## Command-line client

```bash
node client.js demographics 6      # QRY^A19 for MediLink patient 6
node client.js results 6           # QRY^R02
node client.js appointments 6      # SQM^S25
node client.js send message.hl7    # send any HL7 file
```

MediLink sends to this server automatically (see `backend/src/modules/hl7`). Set
`HL7_TRANSPORT=local` in `backend/.env` to acknowledge locally without the EMR.
