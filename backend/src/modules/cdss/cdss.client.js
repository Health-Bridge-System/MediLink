// Calls the Python DICOM quality-control service. There is deliberately no
// random/demo prediction fallback: an unavailable CDSS is reported as unavailable.
// `cdss` is { url, apiKey }; the service rejects calls without its API key.
function base(cdss) {
  if (!cdss?.url) throw new Error('CDSS_URL is not configured. Start the Python CDSS service first.');
  return cdss.url.replace(/\/$/, '');
}

export async function analyzeStudy({ studyId, studyUid, modality, expectedPatientId }, cdss) {
  const res = await fetch(`${base(cdss)}/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': cdss.apiKey },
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
    ai: body.ai ?? null,
    heatmap: typeof body.heatmap === 'string' && body.heatmap.startsWith('data:image/png;base64,') ? body.heatmap : null,
    heatmapLabel: body.heatmap_label ?? null,
  };
}

// Loads one series as an int16 Hounsfield volume (raw bytes + JSON metadata header).
export async function fetchVolume({ studyUid, seriesUid, maxSize = 256 }, cdss) {
  const query = new URLSearchParams({ study_uid: studyUid, max_size: String(maxSize), ...(seriesUid && { series_uid: seriesUid }) });
  const res = await fetch(`${base(cdss)}/volume?${query}`, { headers: { 'X-API-Key': cdss.apiKey }, signal: AbortSignal.timeout(150_000) });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const error = new Error(`CDSS service responded ${res.status}: ${body?.detail ?? res.statusText}`);
    error.status = res.status;
    throw error;
  }
  return { meta: JSON.parse(res.headers.get('x-volume-meta') ?? '{}'), body: Buffer.from(await res.arrayBuffer()) };
}
