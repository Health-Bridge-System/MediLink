"""Small client for the Orthanc REST API (the MediLink PACS)."""

from __future__ import annotations

import httpx

from .settings import settings

# Orthanc transcodes compressed files to this on request, so pydicom never
# needs extra codec packages.
EXPLICIT_VR_LITTLE_ENDIAN = "1.2.840.10008.1.2.1"


class OrthancError(RuntimeError):
    pass


class StudyNotFound(OrthancError):
    pass


class Orthanc:
    def __init__(self, base_url: str | None = None, client: httpx.Client | None = None):
        auth = (settings.orthanc_user, settings.orthanc_password) if settings.orthanc_user else None
        self.client = client or httpx.Client(base_url=base_url or settings.orthanc_url, auth=auth, timeout=60)

    def _get(self, path: str, **kw):
        res = self.client.get(path, **kw)
        if res.status_code >= 400:
            raise OrthancError(f"Orthanc GET {path} -> {res.status_code}")
        return res

    def find_study(self, study_uid: str) -> str:
        """Orthanc id of the study with this StudyInstanceUID."""
        res = self.client.post("/tools/find", json={"Level": "Study", "Query": {"StudyInstanceUID": study_uid}})
        if res.status_code >= 400:
            raise OrthancError(f"Orthanc find -> {res.status_code}")
        ids = res.json()
        if not ids:
            raise StudyNotFound(f"Study {study_uid} is not stored in the PACS yet")
        return ids[0]

    def series_of_study(self, orthanc_study_id: str) -> list[dict]:
        return self._get(f"/studies/{orthanc_study_id}/series").json()

    def instance_file(self, instance_id: str) -> bytes:
        res = self.client.get(f"/instances/{instance_id}/file", params={"transcode": EXPLICIT_VR_LITTLE_ENDIAN})
        if res.status_code == 400:  # older Orthanc without transcoding: send as stored
            res = self.client.get(f"/instances/{instance_id}/file")
        if res.status_code >= 400:
            raise OrthancError(f"Orthanc instance {instance_id} -> {res.status_code}")
        return res.content

    def series_files(self, series: dict) -> list[bytes]:
        return [self.instance_file(i) for i in series["Instances"]]

    def upload(self, dicom_bytes: bytes) -> dict:
        res = self.client.post("/instances", content=dicom_bytes, headers={"Content-Type": "application/dicom"})
        if res.status_code >= 400:
            raise OrthancError(f"Orthanc upload -> {res.status_code}: {res.text[:200]}")
        return res.json()
