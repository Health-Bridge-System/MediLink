# HL7 interface specification

MediLink exchanges **HL7 version 2.5.1** messages with the hospital EMR (`emr/`). The connection is
**MLLP over mutual TLS** (TLS 1.2 or newer, port 2575): each message is sent as `0x0B` + message + `0x1C 0x0D`, and the
receiver answers on the same connection. HL7 v2 has no sign-in of its own, so the certificates are the
authentication: the EMR accepts only a client certificate signed by the MediLink CA, and MediLink checks the
EMR's server certificate against the same CA. `scripts/setup-security.sh` creates the CA and both certificates.

| | MediLink | EMR |
|---|---|---|
| Application / facility (MSH-3/4, MSH-5/6) | `MEDILINK` / `LAB_IMAGING` | `EMR_SIM` / `HOSPITAL` |
| Role | Sends events and queries | Stores records, answers ACKs and queries |
| Code | `backend/src/modules/hl7/` | `emr/emr.js`, `emr/server.js` |

## Encoding

- Segments are separated by a carriage return (`\r`); fields by `|`; components by `^`; repetitions by `~`.
- Reserved characters inside values are escaped: `\F\` `|`, `\S\` `^`, `\R\` `~`, `\T\` `&`, `\E\` `\`.
- Times are `YYYYMMDDHHMMSS`, dates `YYYYMMDD`.
- Patients are identified in PID-3 by the MediLink number (`<id>^^^MEDILINK^MR`) and the national ID (`<nid>^^^EG^NI`).

## Messages MediLink sends

| Message | Trigger in MediLink | Segments |
|---|---|---|
| **ADT^A04** register patient | Reception or self-registration | MSH, EVN, PID, PV1 |
| **SIU^S12** new appointment | Appointment booked | MSH, SCH, PID, AIS |
| **ORM^O01** new order | Doctor places an order | MSH, PID, PV1, then ORC + OBR per test |
| **ORU^R01** results | Lab results entered, or radiology report signed | MSH, PID, OBR, OBX per value (report: OBX TX FINDINGS / IMPRESSION) |
| **QRY^A19** demographics query | Doctor clicks "Query EMR" | MSH, QRD |
| **QRY^R02** results query | same | MSH, QRD |
| **SQM^S25** appointments query | same | MSH, QRD |

Queries put the patient in **QRD-8** (`<id>^^^MEDILINK^MR`) and the subject in QRD-9 (`DEM`, `RES`, `APN`).

## Replies from the EMR

| Reply | To | Segments |
|---|---|---|
| **ACK** | ADT, SIU, ORM, ORU | MSH, MSA |
| **ADR^A19** | QRY^A19 | MSH, MSA, QAK, QRD, PID, PV1 |
| **ORF^R04** | QRY^R02 | MSH, MSA, QAK, QRD, PID, then OBR + OBX for each result |
| **SQR^S25** | SQM^S25 | MSH, MSA, QAK, QRD, PID, then SCH + AIS for each appointment |

**MSA-1 acknowledgement codes**

| Code | Meaning | Example |
|---|---|---|
| `AA` | Application accept | Message stored |
| `AE` | Application error: understood but the content is wrong | ORU without an OBR, ADT without a PID |
| `AR` | Application reject: cannot be processed | Unsupported message type or HL7 version, missing control ID |

MSA-2 repeats the control ID (MSH-10) of the message being acknowledged. **QAK-2** is `OK` when the patient
was found and `NF` when the EMR has no record.

## Field reference (the fields MediLink fills)

| Field | Content |
|---|---|
| MSH-7 | Message time |
| MSH-9 | Type, e.g. `ORU^R01^ORU_R01` |
| MSH-10 | Unique control ID, e.g. `MLMXHUH53LUAVD` |
| MSH-11 / MSH-12 | `P` (production) / `2.5.1` |
| PID-3 / 5 / 7 / 8 / 11 / 13 | Identifiers / family^given name / birth date / sex / address / phone |
| PV1-2 | `O` outpatient |
| SCH-1 / SCH-11.4 | Appointment number / start time |
| AIS-3 | Service code^name^MEDILINK, e.g. `LAB002^Basic Metabolic Panel^MEDILINK` |
| ORC-1 / ORC-2 / ORC-7.6 / ORC-12 | `NW` new order / placer number `<order>-<item>` / priority `S` or `R` / ordering doctor |
| OBR-2 / OBR-4 / OBR-25 | Placer number / service / result status `F` final |
| OBX-2 / 3 / 5 / 6 / 7 / 8 | Value type `NM` `ST` `TX` / test / value / unit / reference range / flag |

**OBX-8 flags:** `N` normal, `H` high, `L` low, `AA` critical (MediLink's critical results), `HH`/`LL` critically high/low.

## Example: lab result and its acknowledgement

```
MSH|^~\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261210194220||ORU^R01^ORU_R01|MLMXHUH53LUAVD|P|2.5.1
PID|1||6^^^MEDILINK^MR~25301268818511^^^EG^NI||Hosny Saleh^Tamer||19530125|M|||90 Mohandessin, Giza||+201524594255
OBR|1|108-125||LAB002^Basic Metabolic Panel^MEDILINK|||20261210194220||||||||||||||||||F
OBX|1|NM|Sodium||138|mmol/L|135-145|N|||F
OBX|2|NM|Potassium||6.4|mmol/L|3.5-5.1|AA|||F
```

```
MSH|^~\&|EMR_SIM|HOSPITAL|MEDILINK|LAB_IMAGING|20261210194220||ACK^R01^ACK|ACKMJ3K2Q0007|P|2.5.1
MSA|AA|MLMXHUH53LUAVD|Results filed
```

## Reliability

- Every message and reply is stored in `hl7_message` with its direction, status (`QUEUED`, `ACKED`, `FAILED`),
  ACK code and error text, so nothing is lost when the EMR is down.
- A message the EMR does not acknowledge with `AA`, or that cannot be delivered, is `FAILED`. Administrators
  resend it from **HL7 messages** (one message, or all failed ones); it keeps its control ID so the EMR can spot duplicates.
- **Replay all to EMR** sends the full history again, e.g. after the EMR's data volume is reset.
- `HL7_TRANSPORT=local` in `backend/.env` acknowledges locally instead of sending (for working without Docker).

## Trying it by hand

```bash
cd emr
export EMR_TLS_CA=../certs/ca.crt EMR_TLS_CERT=../certs/medilink-client.crt EMR_TLS_KEY=../certs/medilink-client.key
node client.js demographics 6     # QRY^A19 for patient 6
node client.js results 6          # QRY^R02
node client.js appointments 6     # SQM^S25
```

The EMR web console (http://localhost:8090) shows everything the EMR has received and every message with the reply it sent.
