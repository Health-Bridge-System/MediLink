"""CT lung segmentation with a pretrained U-Net.

Model: lungmask ``R231`` (Hofmanninger et al., European Radiology Experimental, 2020),
a U-Net trained on 231 routine CT scans with a wide range of lung diseases
(fibrosis, effusion, tumours, consolidation). Unlike a fixed HU threshold it keeps
dense, diseased lung inside the mask and separates the right and left lung.

The rule-based analysis then runs inside this AI mask.
"""
from __future__ import annotations

import warnings
from functools import lru_cache

import numpy as np

# lungmask 0.2.20 uses a scikit-image name that is deprecated (still works); keep the logs clean.
warnings.filterwarnings("ignore", category=FutureWarning, module="lungmask")

MODEL_NAME = "lungmask-U-Net-R231"


@lru_cache(maxsize=1)
def _inferer():
    from lungmask import LMInferer

    return LMInferer(modelname="R231", force_cpu=True, tqdm_disable=True)


def warm_up() -> None:
    _inferer()


def segment_lungs_ai(volume_hu: np.ndarray) -> np.ndarray:
    """Return a label volume (0 background, 1 right lung, 2 left lung) in [z, y, x] order."""
    labels = _inferer().apply(volume_hu.astype(np.int16))
    return np.asarray(labels, dtype=np.uint8)
