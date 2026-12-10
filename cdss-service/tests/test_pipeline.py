"""Round trip on synthetic phantoms: numpy -> DICOM -> volume -> analyzer.

Run from cdss-service/:  python -m pytest -q
"""

import numpy as np
import pydicom
from io import BytesIO

from app.analyzers import analyze_series
from app.analyzers.ct_chest import analyze as analyze_ct, fleischner
from app.analyzers.head import analyze_mr_brain
from app.synth import build_series, phantoms
from app.synth.writer import write_series
from app.volume import load_series

STUDY = "1.2.826.0.1.3680043.8.498.1"
PATIENT = {"id": "ML-00001", "name": "TEST^PHANTOM", "sex": "O"}


def test_writer_round_trip_keeps_hu_and_order():
    vol = np.stack([np.full((16, 16), v, np.float32) for v in (-1000, 0, 400)])
    files = write_series(vol, study_uid=STUDY, series_uid=STUDY + ".2", series_number=1, modality="CT",
                         body_part="CHEST", description="t", patient_id="X", patient_name="Y", spacing=(2.0, 1.0, 1.0))
    ds = pydicom.dcmread(BytesIO(files[0]))
    assert ds.StudyInstanceUID == STUDY and ds.Modality == "CT"
    series = load_series(list(reversed(files)))  # shuffled input is re-sorted by position
    assert series.pixels.shape == (3, 16, 16)
    assert np.allclose(series.pixels[:, 0, 0], [-1000, 0, 400])
    assert series.spacing == (2.0, 1.0, 1.0)


def test_ct_chest_finds_the_synthetic_nodule():
    rng = np.random.default_rng(7)
    vol, nodule = phantoms.ct_chest(rng, slices=60, size=192, spacing=(5.0, 1.8, 1.8), nodule=True)
    files = write_series(vol, study_uid=STUDY, series_uid=STUDY + ".3", series_number=1, modality="CT",
                         body_part="CHEST", description="Axial", patient_id="X", patient_name="Y", spacing=(5.0, 1.8, 1.8))
    result = analyze_ct(load_series(files))
    assert result.measurements["lung_volume_ml"] > 500
    nod = [f for f in result.findings if f.label == "Lung nodule"]
    assert nod, result.measurements
    best = min(nod, key=lambda f: abs(f.slice_index - nodule["slice"]) + abs(f.row - nodule["row"]) + abs(f.col - nodule["col"]))
    assert abs(best.slice_index - nodule["slice"]) <= 2
    assert abs(best.size_mm - nodule["diameter_mm"]) < 5


def test_fleischner_categories():
    assert "no routine" in fleischner(4)
    assert "6-12 months" in fleischner(7)
    assert "3 months" in fleischner(12)


def test_mr_brain_flags_the_lesion():
    vol, lesion = phantoms.mr_head(np.random.default_rng(3), weighting="FLAIR")
    files = write_series(vol, study_uid=STUDY, series_uid=STUDY + ".4", series_number=1, modality="MR",
                         body_part="HEAD", description="Axial FLAIR", patient_id="X", patient_name="Y", spacing=(5.0, 0.9, 0.9))
    result = analyze_mr_brain(load_series(files))
    assert result.prediction != "No finding"
    assert any(abs(f.slice_index - lesion["slice"]) <= 2 for f in result.findings)


def test_every_seeded_modality_can_be_synthesised(tmp_path):
    plans = [
        ("CR", "CHEST", "PA view", 1),
        ("DX", "KNEE", "Lateral", 1),
        ("CT", "CHEST", "Axial 2.5 mm mediastinal", 50),
        ("MR", "HEAD", "Sagittal T1", 20),
        ("US", "ABDOMEN", "Abdomen survey", 5),
    ]
    for i, (mod, body, desc, n) in enumerate(plans, start=1):
        files = build_series(STUDY, {"series_uid": f"{STUDY}.{10 + i}", "modality": mod, "body_part": body, "description": desc, "num_instances": n}, i, PATIENT)
        series = load_series(files)
        assert series.modality == mod and series.pixels.shape[0] == len(files)
        # Unsupported combinations must answer honestly instead of guessing.
        if (mod, body) in (("DX", "KNEE"), ("US", "ABDOMEN")):
            assert analyze_series(series, mod, tmp_path, "t").prediction == "Not analysed"
