import { parseDicom } from './parser.js';
import { buildSeries } from './series.js';

// Downloads every instance of a series (a few in parallel), parses it and
// builds the volume. client.binary(path, signal) returns an ArrayBuffer.
export async function loadSeries(client, instanceIds, { signal, onProgress, concurrency = 6 } = {}) {
  const parsed = new Array(instanceIds.length);
  let next = 0;
  let done = 0;
  const errors = [];

  async function worker() {
    while (next < instanceIds.length) {
      const idx = next++;
      if (signal?.aborted) return;
      try {
        const buf = await client.binary(`/dicom/instances/${instanceIds[idx]}/file`, signal);
        parsed[idx] = parseDicom(buf);
      } catch (err) {
        if (signal?.aborted) return;
        errors.push(err.message);
      }
      onProgress?.(++done, instanceIds.length);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, instanceIds.length) }, worker));
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const ok = parsed.filter(Boolean);
  if (!ok.length) throw new Error(errors[0] ?? 'No image could be read');
  const series = buildSeries(ok);
  series.skipped = errors.length;
  return series;
}
