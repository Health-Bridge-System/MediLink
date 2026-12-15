# MediLink guide for clinical staff

For **receptionists, doctors, lab technicians and radiologists**. Open **http://localhost:5173** and sign in
with your staff account. The menu shows only the pages for your role.

## The workflow at a glance

```
Reception registers patient ─► Doctor orders tests / scans ─► Lab tech or radiologist performs them
      (HL7 ADT^A04)                 (HL7 ORM^O01, ICD-10)              │
                                                                       ├─ Lab: enter values → CDSS alerts
                                                                       └─ Imaging: upload DICOM → CDSS analysis → report
                                                                                   │
Results released to doctor and patient (HL7 ORU^R01) ─► Order completed ─► Invoice created ─► Payment
```

---

## Receptionist

**Register a patient.** **Patients → Register patient**. Enter name, 14-digit national ID, birth date, sex and contact
details. The national ID must be unique. MediLink sends the patient to the hospital EMR (HL7 ADT^A04).

**Book appointments.** **Appointments → Book appointment**: choose patient, doctor or service, date and time.
On the day, click **Check in** when the patient arrives, or **Cancel** if the visit is called off. The appointment is completed automatically when its order is completed.

**Take payments.** **Billing** lists every invoice. Invoices are created automatically when an order is
completed, one line per test with its ICD-10 code. Click **Pay**, enter the amount and choose cash, card or
insurance. Partial payments are allowed; the status changes to *Partial* or *Paid*.

**Correct patient details.** Open the patient and click **Edit details**.

---

## Doctor

**Your day.** The **Dashboard** shows your appointments and pending work. Doctors see only their own appointments.

**Open a patient.** **Patients**, search by name, national ID or phone. The record has tabs for orders and
results, diagnoses, prescriptions, appointments, and the **Hospital EMR record** card.

**Order tests or scans.** In the patient record click **New order**.
1. Choose one or more lab tests and/or imaging exams from the catalogue.
2. Set the priority (*Routine*, *Urgent* or *STAT*).
3. Add the diagnosis: its **ICD-10 code** (e.g. `E11.9`, `J18.9`, `I10`) and a description. The code is carried to the invoice.
4. Click **Place order**. The lab and imaging worklists receive it; the EMR gets HL7 ORM^O01.

MediLink warns you if the same test was ordered for this patient in the last 24 hours (duplicate-order CDSS).

**Write a prescription.** **Prescriptions → New prescription**: add each medicine with dose, frequency and
number of days, then write the **treatment plan** (diet, follow-up, warning signs). The patient sees it in their portal.

**Review results.** Completed results appear in the patient's timeline. Critical lab values are also listed under
**Decision support**. For imaging, open the study (see *Viewing images* below) and read the CDSS card and the report.

**Accept or reject CDSS results.** Under **Decision support** (**Accept** / **Reject**), or on the study page (**Acknowledge** / **Reject**), review each automatic
finding. CDSS output is advice only; the decision is yours.

**Query the hospital EMR.** In the patient record, **Hospital EMR record → Query EMR** sends three HL7 queries
(QRY^A19, QRY^R02, SQM^S25) and shows the demographics, results and appointments the EMR holds.
**Show HL7 messages** displays the raw messages.

---

## Lab technician

1. **Lab worklist** lists ordered tests, STAT first.
2. Click **Receive sample** when the sample arrives (the test moves to *In progress*).
3. Click **Enter results**, fill in each value. Units and normal ranges come from the catalogue; MediLink sets
   the flag (*Normal*, *High*, *Low*, *Critical*) automatically.
4. **Save**. Results are released, the doctor and patient can see them, the EMR receives ORU^R01, and the
   order is completed and billed once all its tests are done.

Critical values raise an alert on the Decision support page.
A result cannot be entered twice; ask an administrator to correct a wrong value.

---

## Radiologist

**Upload images.**
1. **Imaging worklist**: check that *PACS connected* is shown at the top.
2. Click **Upload DICOM** on the order and select all the `.dcm` files of the exam (one exam at a time).
3. MediLink stores them in the Orthanc PACS, links the study to the order, runs the imaging CDSS and opens the study.

**Viewing images** (radiologists, doctors; patients without the CDSS markers):

| Mode | Use |
|---|---|
| **Stack** | Scroll through slices; Ctrl + scroll to zoom; right-drag for window/level; middle-drag to pan; **Rotate 90°**, **Invert**, **Reset** |
| Window presets | Lung (1500/−600), Soft tissue (400/40), Bone, Brain. These are CT presets; for MRI adjust by right-dragging |
| Filters | Smooth (Gaussian), Sharpen, Noise reduction (median) |
| **MPR** | Axial, coronal and sagittal at once; click one view to move the others |
| **3D** | Volume rendering: MIP, Bone and soft tissue, Airways and lungs; drag to rotate |
| **Compare** | Another study of the same patient side by side, with linked scrolling |
| Tools | **Length** (mm), **ROI** (mean HU, SD, area) and **Note**, saved to the patient record; only the author can delete them |
| **Open in OHIF** | Opens the same study in the OHIF viewer |

**Imaging CDSS.** Results marked **AI** come from a trained model:
- **Chest X-ray (CR/DX):** a DenseNet-121 classifier gives a probability for 18 findings (pneumonia, effusion,
  cardiomegaly, nodule…). 50% is each finding's threshold; findings above it are listed first. The **Grad-CAM**
  picture shows in red the regions that raised the top score: check that they are in the lungs, not on a label or tube.
- **Chest CT:** a U-Net segments the right and left lung; the rules then measure the emphysema index (LAA%-950)
  and find nodules with the Fleischner 2017 follow-up advice inside that mask. Nodules are circled when **CDSS markers**
  is ticked. The card also shows how well the AI mask agrees with a simple threshold mask (Dice); a low value means
  check the segmentation.
- **Other studies:** image-quality checks only.

The models were trained on public data and were not validated in this center. Acknowledge or reject the result; **Run analysis again** repeats it.

**Report.** Write *Findings* and *Impression*, **Save draft**, then **Sign & release**. Signing releases the report,
sends HL7 ORU^R01 and completes the order. A signed report cannot be edited.

---

## Good practice

- Sign out when you leave a shared computer.
- Everything you open or change is recorded in the audit log.
- CDSS suggestions never replace your clinical judgement.
