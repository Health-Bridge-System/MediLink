// Small REST client for the local Orthanc PACS.
export class OrthancClient {
  constructor({ url, username = '', password = '' }) {
    this.url = url.replace(/\/$/, '');
    this.username = username;
    this.password = password;
  }

  headers(extra = {}) {
    const headers = { Accept: 'application/json', ...extra };
    if (this.username || this.password) {
      headers.Authorization = `Basic ${Buffer.from(`${this.username}:${this.password}`).toString('base64')}`;
    }
    return headers;
  }

  async request(path, options = {}) {
    let response;
    try {
      response = await fetch(`${this.url}${path}`, {
        ...options,
        headers: this.headers(options.headers ?? {}),
        signal: options.signal ?? AbortSignal.timeout(60_000),
      });
    } catch (error) {
      throw new Error(`Cannot reach Orthanc PACS at ${this.url}: ${error.message}`);
    }

    const contentType = response.headers.get('content-type') ?? '';
    const payload = contentType.includes('application/json')
      ? await response.json().catch(() => null)
      : await response.text().catch(() => '');

    if (!response.ok) {
      const message = typeof payload === 'string' ? payload : payload?.Message ?? payload?.message ?? JSON.stringify(payload);
      throw new Error(`Orthanc returned HTTP ${response.status}: ${message || response.statusText}`);
    }
    return payload;
  }

  getSystem() {
    return this.request('/system');
  }

  async uploadInstance(buffer) {
    const uploaded = await this.request('/instances', {
      method: 'POST',
      headers: { 'Content-Type': 'application/dicom' },
      body: buffer,
      signal: AbortSignal.timeout(120_000),
    });
    const instance = uploaded.ParentStudy ? uploaded : await this.request(`/instances/${uploaded.ID}`);
    if (!instance.ParentStudy) throw new Error('Orthanc accepted the instance but did not return its parent study identifier.');
    return {
      instanceId: uploaded.ID,
      orthancStudyId: instance.ParentStudy,
      orthancSeriesId: instance.ParentSeries,
      status: uploaded.Status ?? 'Success',
    };
  }

  getStudy(orthancStudyId) {
    return this.request(`/studies/${encodeURIComponent(orthancStudyId)}`);
  }

  // Deletes a study from the PACS. Returns false when Orthanc does not have it.
  async deleteStudy(orthancStudyId) {
    try {
      await this.request(`/studies/${encodeURIComponent(orthancStudyId)}`, { method: 'DELETE' });
      return true;
    } catch (error) {
      if (/HTTP 404/.test(error.message)) return false;
      throw error;
    }
  }

  // Makes a copy of a study with new Study/Series/SOP Instance UIDs (Orthanc regenerates them).
  async copyStudyWithNewUids(orthancStudyId) {
    const copy = await this.request(`/studies/${encodeURIComponent(orthancStudyId)}/modify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Replace: {}, KeepSource: true, Force: true }),
      signal: AbortSignal.timeout(300_000),
    });
    if (!copy?.ID) throw new Error('Orthanc did not return the copied study.');
    return copy.ID;
  }

  getSeries(orthancSeriesId) {
    return this.request(`/series/${encodeURIComponent(orthancSeriesId)}`);
  }
}
