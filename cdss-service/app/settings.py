"""Runtime settings, read once from environment variables."""

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    orthanc_url: str = os.getenv("ORTHANC_URL", "http://localhost:8042").rstrip("/")
    orthanc_user: str = os.getenv("ORTHANC_USER", "")
    orthanc_password: str = os.getenv("ORTHANC_PASSWORD", "")
    data_dir: Path = Path(os.getenv("CDSS_DATA_DIR", "./data"))
    # Set to "0" to skip the PyTorch chest X-ray model (e.g. on a machine without torch).
    enable_xray_model: bool = os.getenv("CDSS_ENABLE_XRAY_MODEL", "1") == "1"

    @property
    def heatmap_dir(self) -> Path:
        return self.data_dir / "heatmaps"

    @property
    def analysis_dir(self) -> Path:
        return self.data_dir / "analyses"


settings = Settings()
