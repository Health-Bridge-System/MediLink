# MediLink DICOM integration

The website no longer renders generated/synthetic image pixels. A radiologist uploads real DICOM instances from an imaging order. The backend forwards each file to Orthanc, then reads the real StudyInstanceUID and SeriesInstanceUID values from PACS before creating the MediLink study records.

OHIF Viewer is served separately at `http://localhost:3001` and is embedded in the MediLink study page. It retrieves images from Orthanc using DICOMweb through the local nginx proxy. Standard tools are provided by OHIF; availability of MPR/3D depends on the modality and whether the uploaded study contains a suitable volumetric stack.

The `sample-data/ct-phantom` folder contains a small, synthetic CT phantom with three DICOM slices for software smoke testing only. It is not clinical data and is not automatically inserted into the app.
