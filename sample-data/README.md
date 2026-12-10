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
