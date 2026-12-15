"""Wrap a chest X-ray image (PNG/JPEG) in a DICOM CR file, so it can be uploaded to MediLink.

    python sample-data/image_to_dicom_cr.py input.png output.dcm [--patient-id MRN] [--name "Last^First"]

The file gets new UIDs each run and no patient data except what you pass.
"""
import argparse
import datetime

import numpy as np
from PIL import Image
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

CR_STORAGE = "1.2.840.10008.5.1.4.1.1.1"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("image")
    parser.add_argument("output")
    parser.add_argument("--patient-id", default="DEMO-XR")
    parser.add_argument("--name", default="Demo^ChestXray")
    args = parser.parse_args()

    pixels = np.asarray(Image.open(args.image).convert("L"), dtype=np.uint8)
    now = datetime.datetime.now()

    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = CR_STORAGE
    meta.MediaStorageSOPInstanceUID = generate_uid()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian

    ds = FileDataset(args.output, {}, file_meta=meta, preamble=b"\0" * 128)
    ds.SOPClassUID = CR_STORAGE
    ds.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
    ds.StudyInstanceUID = generate_uid()
    ds.SeriesInstanceUID = generate_uid()
    ds.Modality = "CR"
    ds.BodyPartExamined = "CHEST"
    ds.ViewPosition = "PA"
    ds.StudyDescription = "Chest X-ray (PA)"
    ds.SeriesDescription = "PA"
    ds.PatientID = args.patient_id
    ds.PatientName = args.name
    ds.StudyDate = ds.SeriesDate = now.strftime("%Y%m%d")
    ds.StudyTime = now.strftime("%H%M%S")
    ds.SeriesNumber = ds.InstanceNumber = 1
    ds.Rows, ds.Columns = pixels.shape
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = "MONOCHROME2"
    ds.BitsAllocated = ds.BitsStored = 8
    ds.HighBit = 7
    ds.PixelRepresentation = 0
    ds.PixelData = pixels.tobytes()
    ds.save_as(args.output, enforce_file_format=True)
    print(f"Wrote {args.output}: {pixels.shape[1]}x{pixels.shape[0]} CR, study {ds.StudyInstanceUID}")


if __name__ == "__main__":
    main()
