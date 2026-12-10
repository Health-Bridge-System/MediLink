# Test-only DICOM data

`ct-phantom/` contains sixteen small, uncompressed Explicit VR Little Endian CT DICOM instances. They share one StudyInstanceUID and one SeriesInstanceUID, so selecting all three files tests a real multi-instance DICOM upload, Orthanc storage, DICOMweb retrieval and stack scrolling in OHIF.

The image is a computer-generated phantom with the DICOM PatientID `ML-TEST-001`. It is included only to test the software pipeline. It is not a patient scan, is not suitable for clinical interpretation, and must never be used to make a diagnosis or treatment decision.

In the MediLink website, sign in as a radiologist, open an outstanding radiology order, click **Upload DICOM**, browse to this folder and select all sixteen `.dcm` files.
