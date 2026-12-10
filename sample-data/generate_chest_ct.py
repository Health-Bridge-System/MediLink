"""Generate two synthetic chest CT studies (baseline and follow-up) as DICOM files.

They are test phantoms, not patient images: an elliptical body with fat and
muscle, two lungs, an emphysema region in the right upper lung, branching
vessels, the heart, the spine and one solid nodule that grows between the
two studies. Use them to try the MediLink viewer (MPR, 3D, compare) and the
chest CT CDSS rules.

Run inside the CDSS image, which has pydicom, numpy and scipy:
    docker run --rm -v "$PWD/sample-data:/out" medilink-cdss python /out/generate_chest_ct.py /out
"""

import os
import sys
from datetime import datetime

import numpy as np
import pydicom
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import CTImageStorage, ExplicitVRLittleEndian, generate_uid

SIZE, SLICES = 256, 80
PIXEL_MM, SLICE_MM = 1.4, 3.0


def ellipsoid(z, y, x, center, radii):
    return ((z - center[0]) / radii[0]) ** 2 + ((y - center[1]) / radii[1]) ** 2 + ((x - center[2]) / radii[2]) ** 2 <= 1


def tube(z, y, x, start, end, radius):
    start, end = np.array(start, float), np.array(end, float)
    direction = end - start
    length = np.linalg.norm(direction)
    direction /= length
    rel = np.stack([z - start[0], y - start[1], x - start[2]], axis=-1)
    t = np.clip(rel @ direction, 0, length)
    nearest = start + t[..., None] * direction
    return np.linalg.norm(np.stack([z, y, x], axis=-1) - nearest, axis=-1) <= radius


def phantom(nodule_mm, seed):
    rng = np.random.default_rng(seed)
    # Coordinates in millimetres.
    z, y, x = np.meshgrid(np.arange(SLICES) * SLICE_MM, np.arange(SIZE) * PIXEL_MM, np.arange(SIZE) * PIXEL_MM, indexing="ij")
    cz, cy, cx = SLICES * SLICE_MM / 2, SIZE * PIXEL_MM / 2, SIZE * PIXEL_MM / 2

    hu = np.full(z.shape, -1000.0)
    body = ((y - cy) / 120) ** 2 + ((x - cx) / 165) ** 2 <= 1
    hu[body] = -100                                              # subcutaneous fat
    hu[((y - cy) / 110) ** 2 + ((x - cx) / 155) ** 2 <= 1] = 40  # muscle and mediastinum

    right = ellipsoid(z, y, x, (cz, cy - 5, cx - 70), (115, 80, 55))  # patient right = image left
    left = ellipsoid(z, y, x, (cz, cy - 5, cx + 70), (110, 78, 50))
    lungs = (right | left) & (z > 6) & (z < SLICES * SLICE_MM - 6)
    hu[lungs] = -860

    # Emphysema: low-attenuation region in the right upper lung.
    emphysema = right & ellipsoid(z, y, x, (cz + 60, cy - 20, cx - 75), (45, 45, 38))
    hu[emphysema] = -975

    heart = ellipsoid(z, y, x, (cz - 30, cy + 10, cx + 15), (55, 55, 50))
    hu[heart] = 45
    spine = ((y - (cy + 95)) ** 2 + (x - cx) ** 2 <= 18 ** 2)
    hu[spine] = 650

    # Branching vessels (long and thin, so the nodule rule must ignore them).
    for side in (-1, 1):
        hilum = (cz, cy, cx + side * 40)
        for dz, dy, dx in [(70, -40, 25), (-70, -30, 30), (40, 50, 35), (-50, 45, 30), (0, -55, 45)]:
            hu[tube(z, y, x, hilum, (cz + dz, cy + dy, cx + side * (40 + dx)), 2.0) & lungs] = 35

    # Solid nodule in the right lower lung, outside the emphysema region.
    nodule = ellipsoid(z, y, x, (cz - 45, cy + 20, cx - 90), (nodule_mm / 2,) * 3)
    hu[nodule] = 30

    hu += rng.normal(0, 12, hu.shape)
    return np.clip(hu, -1024, 3000)


def write_study(out_dir, volume, label, study_date, description):
    os.makedirs(out_dir, exist_ok=True)
    study_uid, series_uid, frame_uid = generate_uid(), generate_uid(), generate_uid()
    stored = (volume + 1024).astype(np.uint16)
    for index in range(SLICES):
        meta = FileMetaDataset()
        meta.MediaStorageSOPClassUID = CTImageStorage
        meta.MediaStorageSOPInstanceUID = generate_uid()
        meta.TransferSyntaxUID = ExplicitVRLittleEndian
        ds = FileDataset(None, {}, file_meta=meta, preamble=b"\0" * 128)
        ds.SOPClassUID = CTImageStorage
        ds.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
        ds.StudyInstanceUID, ds.SeriesInstanceUID, ds.FrameOfReferenceUID = study_uid, series_uid, frame_uid
        ds.PatientName, ds.PatientID = "Phantom^Chest", "ML-PHANTOM-CHEST"
        ds.PatientSex, ds.PatientBirthDate = "O", "19700101"
        ds.Modality, ds.BodyPartExamined = "CT", "CHEST"
        ds.StudyDate = ds.SeriesDate = study_date
        ds.StudyTime = ds.SeriesTime = "100000"
        ds.StudyDescription = f"CT Chest phantom ({label})"
        ds.SeriesDescription = description
        ds.StudyID, ds.SeriesNumber, ds.InstanceNumber = "1", 1, index + 1
        ds.ImagePositionPatient = [-SIZE * PIXEL_MM / 2, -SIZE * PIXEL_MM / 2, -index * SLICE_MM]
        ds.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
        ds.SliceLocation = -index * SLICE_MM
        ds.PixelSpacing, ds.SliceThickness = [PIXEL_MM, PIXEL_MM], SLICE_MM
        ds.Rows = ds.Columns = SIZE
        ds.SamplesPerPixel, ds.PhotometricInterpretation = 1, "MONOCHROME2"
        ds.BitsAllocated, ds.BitsStored, ds.HighBit, ds.PixelRepresentation = 16, 16, 15, 0
        ds.RescaleIntercept, ds.RescaleSlope, ds.RescaleType = -1024, 1, "HU"
        ds.WindowCenter, ds.WindowWidth = -600, 1500
        ds.KVP, ds.ConvolutionKernel = 120, "LUNG"
        ds.ContentDate, ds.ContentTime = study_date, datetime.now().strftime("%H%M%S")
        # Slice 0 is the top of the chest (highest z in the phantom).
        ds.PixelData = stored[SLICES - 1 - index].tobytes()
        ds.save_as(os.path.join(out_dir, f"CT_Chest_{index + 1:03d}.dcm"), enforce_file_format=True)


if __name__ == "__main__":
    root = sys.argv[1] if len(sys.argv) > 1 else "."
    write_study(os.path.join(root, "chest-ct-baseline"), phantom(7, seed=1), "baseline", "20260115", "Chest CT lung kernel - baseline")
    write_study(os.path.join(root, "chest-ct-followup"), phantom(11, seed=2), "follow-up", "20261201", "Chest CT lung kernel - follow-up")
    print("Wrote chest-ct-baseline and chest-ct-followup")
