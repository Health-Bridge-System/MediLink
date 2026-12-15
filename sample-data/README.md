# Test-only DICOM data

`ct-phantom/` contains sixteen small, uncompressed Explicit VR Little Endian CT DICOM instances. They share one StudyInstanceUID and one SeriesInstanceUID, so selecting all three files tests a real multi-instance DICOM upload, Orthanc storage, DICOMweb retrieval and stack scrolling in OHIF.

The image is a computer-generated phantom with the DICOM PatientID `ML-TEST-001`. It is included only to test the software pipeline. It is not a patient scan, is not suitable for clinical interpretation, and must never be used to make a diagnosis or treatment decision.

In the MediLink website, sign in as a radiologist, open an outstanding radiology order, click **Upload DICOM**, browse to this folder and select all sixteen `.dcm` files.

## Chest CT phantoms (baseline and follow-up)

`chest-ct-baseline/` and `chest-ct-followup/` each hold 80 synthetic chest CT slices (256 × 256, 1.4 mm pixels, 3 mm slices) with lungs, an emphysema region, vessels, the heart, the spine and one solid nodule (7 mm at baseline, 11 mm at follow-up). PatientID is `ML-PHANTOM-CHEST`, so a patient-ID mismatch warning is expected.

Upload each folder to a **CT Chest** order of the same patient, then open the study to see the CDSS findings and use **Compare**. Regenerate them with:

```bash
docker run --rm -v "$PWD/sample-data:/out" medilink-repo-cdss python /out/generate_chest_ct.py /out
```

They are test phantoms, not patient scans, and must never be used for clinical decisions.

## Chest X-ray (`chest-xray/`)

`nih-00000001_000.png` is image 00000001_000 of the NIH ChestX-ray14 dataset (released by the NIH Clinical
Center for public use; labelled *Cardiomegaly*), taken from the TorchXRayVision test files at 512×512.
`chest-xray-pa.dcm` is the same image wrapped as a DICOM CR with no patient data, made with:

```bash
python sample-data/image_to_dicom_cr.py sample-data/chest-xray/nih-00000001_000.png sample-data/chest-xray/chest-xray-pa.dcm
```

Upload it to a *Chest X-ray (PA)* order to see the AI classifier and its Grad-CAM map. In demo mode it can be
uploaded again and again (MediLink copies it with new UIDs).
