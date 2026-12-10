// Calls the Python DICOM quality-control service. There is deliberately no
// random/demo prediction fallback: an unavailable CDSS is reported as unavailable.
export async function analyzeStudy({ studyId, studyUid, modality, expectedPatientId }, cdssUrl) {
  if (!cdssUrl) throw new Error('CDSS_URL is not configured. Start the Python CDSS service first.');

  const res = await fetch(`${cdssUrl.replace(/\/$/, '')}/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ study_id: studyId, dicom_study_uid: studyUid, modality, expected_patient_id: expectedPatientId }),
    signal: AbortSignal.timeout(150_000),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(`CDSS service responded ${res.status}: ${body?.detail ?? res.statusText}`);
  }
  const body = await res.json();
  return {
    model: body.model,
    prediction: body.prediction,
    confidence: body.confidence ?? null,
    scores: body.scores ?? null,
    heatmapPath: body.heatmap_path ?? null,
    kind: body.kind ?? 'unknown',
    summary: body.summary ?? '',
    checks: body.checks ?? [],
    findings: body.findings ?? [],
    nodules: body.nodules ?? [],
    instanceCount: body.instance_count ?? 0,
    seriesCount: body.series_count ?? 0,
    modalityCounts: body.modality_counts ?? {},
    isDiagnostic: body.is_diagnostic === true,
    limitations: body.limitations ?? [],
  };
}

// Loads one series as an int16 Hounsfield volume (raw bytes + JSON metadata header).
export async function fetchVolume({ studyUid, seriesUid, maxSize = 256 }, cdssUrl) {
  if (!cdssUrl) throw new Error('CDSS_URL is not configured. Start the Python CDSS service first.');
  const query = new URLSearchParams({ study_uid: studyUid, max_size: String(maxSize), ...(seriesUid && { series_uid: seriesUid }) });
  const res = await fetch(`${cdssUrl.replace(/\/$/, '')}/volume?${query}`, { signal: AbortSignal.timeout(150_000) });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const error = new Error(`CDSS service responded ${res.status}: ${body?.detail ?? res.statusText}`);
    error.status = res.status;
    throw error;
  }
  return { meta: JSON.parse(res.headers.get('x-volume-meta') ?? '{}'), body: Buffer.from(await res.arrayBuffer()) };
}
