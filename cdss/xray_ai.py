"""Chest X-ray AI: a pretrained DenseNet-121 classifier with Grad-CAM.

Model: TorchXRayVision ``densenet121-res224-all`` (Cohen et al., 2022), trained on
eight public chest X-ray datasets (NIH ChestX-ray14, CheXpert, MIMIC-CXR, PadChest,
RSNA Pneumonia, Google, OpenI, Kaggle). It outputs a calibrated probability for 18
findings; 0.5 is each finding's operating point (the threshold the authors chose
on validation data).

Grad-CAM (Selvaraju et al., 2017) shows which image regions raised the score of
the top finding, so the clinician can check the model looked at the lungs.

Decision support only: the model is not a certified medical device.
"""
from __future__ import annotations

import base64
import io
from functools import lru_cache
from typing import Any

import numpy as np

MODEL_WEIGHTS = "densenet121-res224-all"
MODEL_NAME = f"TorchXRayVision-{MODEL_WEIGHTS}"
POSITIVE = 0.5  # calibrated operating point of every finding
WATCH = 0.4  # shown as "borderline" below the operating point


@lru_cache(maxsize=1)
def _model():
    import torch
    import torchxrayvision as xrv

    torch.set_num_threads(max(1, torch.get_num_threads()))
    model = xrv.models.DenseNet(weights=MODEL_WEIGHTS)
    model.eval()
    return model


def warm_up() -> None:
    """Load the weights at start-up so the first study is not slow."""
    _model()


def _pixels(ds: Any) -> np.ndarray:
    """DICOM pixels as float, with the VOI LUT applied and MONOCHROME1 inverted, so bone is bright."""
    from pydicom.pixels import apply_voi_lut

    image = ds.pixel_array.astype(np.float32)
    if image.ndim == 3:  # colour or multi-frame: use the first frame / channel
        image = image[..., 0] if image.shape[-1] in (3, 4) else image[0]
    try:
        image = apply_voi_lut(image, ds).astype(np.float32)
    except Exception:
        pass
    if str(getattr(ds, "PhotometricInterpretation", "")).upper() == "MONOCHROME1":
        image = image.max() - image
    low, high = np.percentile(image, [0.5, 99.5])
    if high <= low:
        raise ValueError("The image has no contrast.")
    return np.clip((image - low) / (high - low), 0, 1)


def _prepare(image01: np.ndarray):
    """Centre-crop to a square, resize to 224 and scale to the model's [-1024, 1024] range."""
    import torch
    import torch.nn.functional as F

    h, w = image01.shape
    side = min(h, w)
    top, left = (h - side) // 2, (w - side) // 2
    square = image01[top: top + side, left: left + side]
    tensor = torch.from_numpy(np.ascontiguousarray(square, dtype=np.float32))[None, None]
    tensor = F.interpolate(tensor, size=(224, 224), mode="area")
    return tensor * 2048 - 1024, square


def _grad_cam(model, x, index: int) -> np.ndarray:
    """Grad-CAM on the last dense block for one output."""
    import torch
    import torch.nn.functional as F

    store: dict[str, torch.Tensor] = {}

    def keep(_module, _inputs, output):
        output.retain_grad()
        store["maps"] = output

    handle = model.features.register_forward_hook(keep)
    try:
        x = x.clone().requires_grad_(False)
        model.zero_grad()
        out = model(x)
        out[0, index].backward()
    finally:
        handle.remove()
    maps, grads = store["maps"], store["maps"].grad
    weights = grads.mean(dim=(2, 3), keepdim=True)
    cam = F.relu((weights * maps).sum(dim=1, keepdim=True))
    cam = F.interpolate(cam, size=(224, 224), mode="bilinear", align_corners=False)[0, 0]
    cam = cam.detach().numpy()
    return cam / cam.max() if cam.max() > 0 else cam


def _overlay_png(square01: np.ndarray, cam: np.ndarray, size: int = 448) -> str:
    """The X-ray in grey with the Grad-CAM map in colour on top, as a PNG data URL."""
    from PIL import Image

    grey = Image.fromarray((square01 * 255).astype(np.uint8)).resize((size, size), Image.BILINEAR).convert("RGB")
    heat = Image.fromarray((cam * 255).astype(np.uint8)).resize((size, size), Image.BILINEAR)
    h = np.asarray(heat, dtype=np.float32) / 255
    # Blue -> yellow -> red colour map, transparent where the map is weak.
    rgb = np.stack([np.clip(2 * h, 0, 1), np.clip(2 - 2 * h, 0, 1) * np.clip(2 * h, 0, 1), np.clip(1 - 2 * h, 0, 1)], -1)
    alpha = np.clip((h - 0.25) / 0.75, 0, 1)[..., None] * 0.55
    base = np.asarray(grey, dtype=np.float32) / 255
    mixed = (base * (1 - alpha) + rgb * alpha) * 255
    buffer = io.BytesIO()
    Image.fromarray(mixed.astype(np.uint8)).save(buffer, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()


def analyze_chest_xray(ds: Any) -> dict[str, Any]:
    """Classify one chest radiograph. Returns scores, findings and a Grad-CAM overlay."""
    import torch

    model = _model()
    image01 = _pixels(ds)
    x, square = _prepare(image01)
    with torch.no_grad():
        probabilities = model(x)[0].numpy()

    scores = {
        name: round(float(p), 3)
        for name, p in zip(model.pathologies, probabilities)
        if name  # unused outputs have an empty name
    }
    ranked = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
    top_name, top_p = ranked[0]
    cam = _grad_cam(model, x, list(model.pathologies).index(top_name))

    findings = []
    for name, p in ranked:
        if p >= POSITIVE:
            severity, verdict = "WARNING", "above the model's operating point"
        elif p >= WATCH:
            severity, verdict = "INFO", "borderline, below the operating point"
        else:
            continue
        findings.append({
            "code": "XRAY_AI",
            "severity": severity,
            "title": f"{name}: {p:.0%}",
            "detail": f"AI probability {p:.0%}, {verdict} ({POSITIVE:.0%}). Confirm on the image.",
        })
    positives = [name for name, p in ranked if p >= POSITIVE]
    if not findings:
        findings.append({
            "code": "XRAY_AI",
            "severity": "OK",
            "title": "No finding reached the AI operating point",
            "detail": f"Highest score: {top_name} {top_p:.0%}.",
        })

    return {
        "prediction": (", ".join(positives[:3]) if positives else "No AI finding above threshold")[:100],
        "confidence": float(top_p),
        "scores": dict(ranked),
        "findings": findings,
        "heatmap": _overlay_png(square, cam),
        "heatmap_label": f"Grad-CAM for {top_name}",
    }
