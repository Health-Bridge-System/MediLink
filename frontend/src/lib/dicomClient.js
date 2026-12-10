import { ApiError, api, tokenStore } from './api.js';

// What the Phase 3 viewer (imaging/viewer/v3) needs from the app: JSON calls
// plus binary downloads/uploads with the signed-in user's token.
async function raw(method, path, { body, signal, contentType } = {}) {
  const token = tokenStore.get();
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      signal,
      body,
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(contentType && { 'Content-Type': contentType }) },
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, 'Cannot reach the MediLink server. Is the backend running?');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.message ?? `Request failed (${res.status})`, data?.details);
  }
  return res;
}

export const dicomClient = {
  get: api.get,
  post: api.post,
  binary: async (path, signal) => (await raw('GET', path, { signal })).arrayBuffer(),
  /** Object URL for an image (e.g. a CDSS heat map); revoke it when done. */
  imageUrl: async (path, signal) => URL.createObjectURL(await (await raw('GET', path, { signal })).blob()),
  upload: async (path, file) => (await raw('POST', path, { body: file, contentType: 'application/dicom' })).json(),
};
