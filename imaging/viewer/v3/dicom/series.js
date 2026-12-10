// Assembles parsed DICOM files into one series: a 3D volume when the slices are
// parallel and evenly spaced (MPR and 3D are then possible), otherwise a stack
// of 2D images (radiographs, ultrasound cine).

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const same = (a, b, eps = 1e-3) => a && b && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < eps);

function percentiles(data, lo, hi) {
  const step = Math.max(1, Math.floor(data.length / 50000));
  const sample = [];
  for (let i = 0; i < data.length; i += step) sample.push(data[i]);
  sample.sort((a, b) => a - b);
  return [sample[Math.floor(lo * (sample.length - 1))], sample[Math.floor(hi * (sample.length - 1))]];
}

/** parsed: [{ tags, frames: Float32Array[] }] from parseDicom */
export function buildSeries(parsed) {
  if (!parsed.length) throw new Error('The series has no images');

  // One entry per frame, all with the most common size.
  const sizes = new Map();
  for (const p of parsed) sizes.set(`${p.tags.rows}x${p.tags.columns}`, (sizes.get(`${p.tags.rows}x${p.tags.columns}`) ?? 0) + p.frames.length);
  const [size] = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0];
  const entries = [];
  for (const p of parsed) {
    if (`${p.tags.rows}x${p.tags.columns}` !== size) continue;
    p.frames.forEach((frame, f) => entries.push({ tags: p.tags, frame, f }));
  }

  const t0 = entries[0].tags;
  const orientation = t0.imageOrientation?.length === 6 ? t0.imageOrientation : null;
  const rowDir = orientation ? orientation.slice(0, 3) : [1, 0, 0];
  const colDir = orientation ? orientation.slice(3, 6) : [0, 1, 0];
  const normal = cross(rowDir, colDir);

  const positioned = orientation && entries.every((e) => e.tags.imagePosition?.length === 3 && same(e.tags.imageOrientation, orientation));
  if (positioned) entries.sort((a, b) => dot(normal, a.tags.imagePosition) - dot(normal, b.tags.imagePosition) || a.f - b.f);
  else entries.sort((a, b) => (a.tags.instanceNumber ?? 0) - (b.tags.instanceNumber ?? 0) || a.f - b.f);

  const width = t0.columns;
  const height = t0.rows;
  const depth = entries.length;
  const ps = t0.pixelSpacing ?? t0.imagerPixelSpacing ?? [1, 1];

  // Slice spacing from positions; the series is a volume if it is regular.
  let sz = t0.sliceThickness || 1;
  let isVolume = false;
  if (positioned && depth >= 3) {
    const d = entries.map((e) => dot(normal, e.tags.imagePosition));
    const gaps = d.slice(1).map((v, i) => v - d[i]);
    const sorted = [...gaps].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (median > 1e-3 && sorted[0] > median * 0.5 && sorted.at(-1) < median * 1.5) {
      sz = median;
      isVolume = true;
    }
  }

  // Int16 storage halves memory for CT/MR when values allow it.
  let integral = true;
  for (const e of entries) {
    const fr = e.frame;
    for (let i = 0; i < fr.length; i += 97) {
      const v = fr[i];
      if (v !== Math.round(v) || v < -32768 || v > 32767) {
        integral = false;
        break;
      }
    }
    if (!integral) break;
  }
  const sliceSize = width * height;
  const data = integral ? new Int16Array(sliceSize * depth) : new Float32Array(sliceSize * depth);
  entries.forEach((e, k) => data.set(e.frame, k * sliceSize));

  const mid = data.subarray(Math.floor(depth / 2) * sliceSize, (Math.floor(depth / 2) + 1) * sliceSize);
  const [p1, p99] = percentiles(mid, 0.01, 0.99);
  const [min, max] = percentiles(data, 0, 1);
  const wc = t0.windowCenter?.[0];
  const ww = t0.windowWidth?.[0];

  return {
    kind: isVolume ? 'volume' : 'stack',
    modality: t0.modality ?? '',
    description: t0.seriesDescription ?? '',
    bodyPart: t0.bodyPart ?? '',
    seriesUid: t0.seriesInstanceUid,
    photometric: t0.photometric ?? 'MONOCHROME2',
    width,
    height,
    depth,
    sliceSize,
    data,
    spacing: [ps[1] ?? 1, ps[0] ?? 1, sz], // [column (x), row (y), slice (z)] in mm
    rowDir,
    colDir,
    normal,
    sopUids: entries.map((e) => (e.tags.numberOfFrames > 1 ? `${e.tags.sopInstanceUid}#${e.f}` : e.tags.sopInstanceUid)),
    min,
    max,
    defaultWindow: ww > 0 ? { width: ww, level: wc } : { width: Math.max(1, p99 - p1), level: (p1 + p99) / 2 },
  };
}
