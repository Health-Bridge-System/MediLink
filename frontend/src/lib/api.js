import { storage } from './storage.js';

const TOKEN_KEY = 'medilink.token';

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details ?? [];
  }

  // { fieldName: 'message' } for showing errors under form fields
  get fieldErrors() {
    return Object.fromEntries(this.details.map((d) => [d.path, d.message]));
  }
}

export const tokenStore = {
  get: () => storage.get(TOKEN_KEY),
  set: (t) => storage.set(TOKEN_KEY, t),
  clear: () => storage.remove(TOKEN_KEY),
};

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

async function request(method, path, body) {
  const headers = { Accept: 'application/json' };
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'Cannot reach the MediLink server. Is the backend running?');
  }

  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized();
    throw new ApiError(res.status, data?.message ?? `Request failed (${res.status})`, data?.details);
  }
  return data;
}


async function uploadDicom(path, file, expectedStudyUid) {
  const headers = { Accept: 'application/json', 'Content-Type': 'application/dicom' };
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (expectedStudyUid) headers['X-Expected-Study-UID'] = expectedStudyUid;

  let res;
  try {
    res = await fetch(`/api${path}`, { method: 'POST', headers, body: file });
  } catch {
    throw new ApiError(0, 'Cannot reach the MediLink server. Is the backend running?');
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized();
    throw new ApiError(res.status, data?.message ?? `Upload failed (${res.status})`, data?.details);
  }
  return data;
}

// Loads a series as raw int16 Hounsfield units plus its JSON metadata header.
async function getVolume(path) {
  const headers = {};
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`/api${path}`, { headers });
  } catch {
    throw new ApiError(0, 'Cannot reach the MediLink server. Is the backend running?');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    if (res.status === 401 && token) onUnauthorized();
    throw new ApiError(res.status, data?.message ?? `Could not load the images (${res.status})`);
  }
  return { meta: JSON.parse(res.headers.get('X-Volume-Meta') ?? '{}'), buffer: await res.arrayBuffer() };
}

export const api = {
  getVolume,
  del: (path) => request('DELETE', path),
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body ?? {}),
  uploadDicom,
  put: (path, body) => request('PUT', path, body ?? {}),
  patch: (path, body) => request('PATCH', path, body ?? {}),
};

export function qs(params) {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return entries.length ? `?${new URLSearchParams(entries)}` : '';
}
