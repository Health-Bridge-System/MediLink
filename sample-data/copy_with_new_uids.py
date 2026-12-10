"""Copy a folder of DICOM files, giving the copy new Study, Series and SOP Instance UIDs.

MediLink links each DICOM study to exactly one imaging order, so the same test
files cannot be uploaded twice. Use this to make a fresh copy for a new order:

    docker run --rm -v "$PWD/sample-data:/tool:ro" -v "<source folder>:/in:ro" -v "<output folder>:/out" \
        medilink-repo-cdss python /tool/copy_with_new_uids.py /in /out

or, with pydicom installed locally:

    python copy_with_new_uids.py <source folder> <output folder>

Pixel data and all other tags are kept; only the identifiers change, so the
relationship between files (same study, same series) is preserved.
"""

import os
import sys

import pydicom
from pydicom.uid import generate_uid


def main(source, target):
    os.makedirs(target, exist_ok=True)
    new_uids = {}

    def fresh(uid):
        if uid not in new_uids:
            new_uids[uid] = generate_uid()
        return new_uids[uid]

    count = 0
    for name in sorted(os.listdir(source)):
        path = os.path.join(source, name)
        if not os.path.isfile(path):
            continue
        try:
            ds = pydicom.dcmread(path)
        except Exception:
            continue  # not a DICOM file (e.g. a README)
        for tag in ("StudyInstanceUID", "SeriesInstanceUID", "SOPInstanceUID", "FrameOfReferenceUID"):
            if tag in ds:
                setattr(ds, tag, fresh(str(getattr(ds, tag))))
        if hasattr(ds, "file_meta") and "MediaStorageSOPInstanceUID" in ds.file_meta:
            ds.file_meta.MediaStorageSOPInstanceUID = ds.SOPInstanceUID
        ds.save_as(os.path.join(target, name if name.lower().endswith(".dcm") else name + ".dcm"))
        count += 1
    print(f"Copied {count} DICOM file(s) to {target} with new UIDs")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: copy_with_new_uids.py <source folder> <output folder>")
    main(sys.argv[1], sys.argv[2])
