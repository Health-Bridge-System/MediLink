"""Chest radiograph classifier: TorchXRayVision DenseNet-121 (trained on 8 public
chest X-ray datasets), with a gradient saliency map so the clinician can see
which region drove the top finding."""

from __future__ import annotations

import time
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

from ..volume import Series
from .common import NO_FINDING, Analysis, Finding, pick, rounded

WEIGHTS = "densenet121-res224-all"
MODEL = f"torchxrayvision/{WEIGHTS}"
# MediLink label -> TorchXRayVision pathology name
LABELS = {
    "Pneumonia": "Pneumonia",
    "Pleural effusion": "Effusion",
    "Cardiomegaly": "Cardiomegaly",
    "Lung nodule": "Nodule",
    "Consolidation": "Consolidation",
    "Atelectasis": "Atelectasis",
    "Pneumothorax": "Pneumothorax",
}


class ModelUnavailable(RuntimeError):
    pass


@lru_cache(maxsize=1)
def _model():
    try:
        import torch  # noqa: F401
        import torchxrayvision as xrv
    except ImportError as err:  # pragma: no cover - depends on the install
        raise ModelUnavailable("PyTorch / torchxrayvision is not installed") from err
    model = xrv.models.DenseNet(weights=WEIGHTS)
    model.eval()
    return model


def _to_square(img: np.ndarray) -> tuple[np.ndarray, tuple[int, int]]:
    """Pad (not crop) to a square so the heat map maps back onto the whole image."""
    h, w = img.shape
    size = max(h, w)
    top, left = (size - h) // 2, (size - w) // 2
    out = np.full((size, size), img.min(), dtype=np.float32)
    out[top : top + h, left : left + w] = img
    return out, (top, left)


def preprocess(image: np.ndarray, monochrome1: bool) -> tuple[np.ndarray, tuple[int, int], int]:
    img = image.astype(np.float32)
    lo, hi = np.percentile(img, [0.5, 99.5])
    img = np.clip((img - lo) / max(hi - lo, 1e-6), 0, 1)
    if monochrome1:
        img = 1 - img
    square, offset = _to_square(img)
    small = np.asarray(Image.fromarray((square * 255).astype(np.uint8)).resize((224, 224), Image.BILINEAR), dtype=np.float32)
    # TorchXRayVision expects [-1024, 1024]
    return (small / 255.0) * 2048 - 1024, offset, square.shape[0]


def _save_heatmap(sal: np.ndarray, shape: tuple[int, int], offset: tuple[int, int], size: int, out_dir: Path, stem: str) -> str:
    sal = ndi.gaussian_filter(sal, 4)
    sal = (sal - sal.min()) / max(float(sal.max() - sal.min()), 1e-6)
    big = np.asarray(Image.fromarray((sal * 255).astype(np.uint8)).resize((size, size), Image.BILINEAR), dtype=np.float32) / 255
    big = big[offset[0] : offset[0] + shape[0], offset[1] : offset[1] + shape[1]]
    # "jet"-like colour map with alpha following intensity
    r = np.clip(1.5 - np.abs(4 * big - 3), 0, 1)
    g = np.clip(1.5 - np.abs(4 * big - 2), 0, 1)
    b = np.clip(1.5 - np.abs(4 * big - 1), 0, 1)
    a = np.clip((big - 0.35) / 0.65, 0, 1) * 0.75
    rgba = (np.stack([r, g, b, a], -1) * 255).astype(np.uint8)
    out_dir.mkdir(parents=True, exist_ok=True)
    name = f"{stem}-{int(time.time())}.png"
    Image.fromarray(rgba, "RGBA").save(out_dir / name)
    return name


def analyze(series: Series, heatmap_dir: Path, stem: str) -> Analysis:
    model = _model()  # raises ModelUnavailable when PyTorch is missing
    import torch

    frame = series.pixels[0]
    x, offset, size = preprocess(frame, series.photometric == "MONOCHROME1")
    tensor = torch.from_numpy(x)[None, None].requires_grad_(True)
    out = model(tensor)[0]

    probs = {}
    for label, name in LABELS.items():
        if name in model.pathologies:
            probs[label] = float(out[model.pathologies.index(name)].detach())
    probs[NO_FINDING] = 1.0 - max(probs.values())
    prediction, confidence = pick(probs)

    target = prediction if prediction != NO_FINDING else max((k for k in probs if k != NO_FINDING), key=probs.get)
    out[model.pathologies.index(LABELS[target])].backward()
    saliency = tensor.grad.detach().abs()[0, 0].numpy()
    heatmap = _save_heatmap(saliency, frame.shape, offset, size, heatmap_dir, stem)

    findings = []
    if prediction != NO_FINDING:
        cy, cx = np.unravel_index(np.argmax(ndi.gaussian_filter(saliency, 6)), saliency.shape)
        scale = size / 224
        findings.append(
            Finding(prediction, confidence, f"Region that most influenced '{prediction}'", 0,
                    series.sop_uids[0] if series.sop_uids else None,
                    round(cy * scale - offset[0], 1), round(cx * scale - offset[1], 1), round(28 * scale, 1))
        )

    return Analysis(
        model=MODEL,
        prediction=prediction,
        confidence=confidence,
        scores=rounded(probs),
        series_uid=series.series_uid,
        findings=findings,
        guidance=["Heat map shows pixels with the largest influence on the top finding; it is not a segmentation."],
        heatmap_file=heatmap,
    )
