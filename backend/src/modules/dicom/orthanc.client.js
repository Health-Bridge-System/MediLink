// Minimal client for the Orthanc REST API (the PACS that stores the DICOM files).
// Node's fetch refuses credentials inside a URL, so they are sent as a header.

const EXPLICIT_VR_LE = '1.2.840.10008.1.2.1';

export class PacsUnavailableError extends Error {}

export class OrthancClient {
  constructor({ url, user, password }) {
    this.base = url.replace(/\/$/, '');
    this.headers = user ? { Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` } : {};
  }

  async #request(method, path, { json, body, contentType, timeout = 60_000 } = {}) {
    let res;
    try {
      res = await fetch(this.base + path, {
        method,
        headers: { ...this.headers, ...(json !== undefined && { 'Content-Type': 'application/json' }), ...(contentType && { 'Content-Type': contentType }) },
        body: json !== undefined ? JSON.stringify(json) : body,
        signal: AbortSignal.timeout(timeout),
      });
    } catch (err) {
      throw new PacsUnavailableError(`PACS (Orthanc) is not reachable at ${this.base}: ${err.message}`);
    }
    return res;
  }

  async #json(method, path, opts) {
    const res = await this.#request(method, path, opts);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Orthanc ${method} ${path} -> ${res.status} ${await res.text().catch(() => '')}`.trim());
    return res.json();
  }

  system() {
    return this.#json('GET', '/system', { timeout: 3000 });
  }

  /** Orthanc id of the study with this StudyInstanceUID, or null. */
  async findStudy(studyUid) {
    const ids = await this.#json('POST', '/tools/find', { json: { Level: 'Study', Query: { StudyInstanceUID: studyUid } } });
    return ids?.[0] ?? null;
  }

  study(orthancStudyId) {
    return this.#json('GET', `/studies/${orthancStudyId}`);
  }

  seriesOfStudy(orthancStudyId) {
    return this.#json('GET', `/studies/${orthancStudyId}/series`);
  }

  parentStudyOfInstance(instanceId) {
    return this.#json('GET', `/instances/${instanceId}/study`);
  }

  /** DICOM bytes, transcoded to uncompressed Explicit VR Little Endian when the PACS can. */
  async instanceFile(instanceId) {
    let res = await this.#request('GET', `/instances/${instanceId}/file?transcode=${EXPLICIT_VR_LE}`);
    if (res.status === 400) res = await this.#request('GET', `/instances/${instanceId}/file`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Orthanc instance ${instanceId} -> ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  /** Stores one DICOM file. Returns { ID, ParentStudy, ParentSeries, Status }. */
  async upload(buffer) {
    const res = await this.#request('POST', '/instances', { body: buffer, contentType: 'application/dicom' });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(body?.Message ?? `Orthanc rejected the file (${res.status})`);
    return body;
  }

  /** Rewrites tags on a whole study; the original copy is removed. Returns the new Orthanc id. */
  async modifyStudy(orthancStudyId, replace) {
    const out = await this.#json('POST', `/studies/${orthancStudyId}/modify`, {
      json: { Replace: replace, Force: true, KeepSource: false },
      timeout: 300_000,
    });
    return out?.ID;
  }
}
