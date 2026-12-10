// Multiplanar reconstruction in index space. A volume has three plane
// families: 'k' (the acquired slices) and two reformats, 'j' and 'i'.
// The 3D cursor is { i, j, k } in voxel indices.

const AXES = ['x', 'y', 'z'];
const NAMES = { x: 'Sagittal', y: 'Coronal', z: 'Axial' };
// Patient LPS: +x left, +y posterior, +z superior
const LETTERS = { x: ['R', 'L'], y: ['A', 'P'], z: ['I', 'S'] };

const dominant = (v) => AXES[[0, 1, 2].reduce((best, i) => (Math.abs(v[i]) > Math.abs(v[best]) ? i : best), 0)];
const neg = (v) => v.map((x) => -x);

/** Letter for a direction, e.g. [0,0,1] -> 'S'. */
export function letter(v) {
  const axis = dominant(v);
  const i = AXES.indexOf(axis);
  return LETTERS[axis][v[i] >= 0 ? 1 : 0];
}

// Reformats show the slice axis vertically, with the superior end on top.
const flipK = (s) => s.normal[2] > 0.5;

export function planes(series) {
  const list = [{ id: 'k', normal: series.normal }];
  if (series.kind === 'volume') list.push({ id: 'j', normal: series.colDir }, { id: 'i', normal: series.rowDir });
  return list.map((p) => ({ ...p, label: NAMES[dominant(p.normal)] }));
}

export function planeDepth(series, plane) {
  return { k: series.depth, j: series.height, i: series.width }[plane];
}

export function planeIndex(cursor, plane) {
  return cursor[plane];
}

/** Image-space (x, y) of the cursor on a plane. */
export function cursorOnPlane(series, plane, c) {
  const kRow = flipK(series) ? series.depth - 1 - c.k : c.k;
  if (plane === 'k') return { x: c.i + 0.5, y: c.j + 0.5 };
  if (plane === 'j') return { x: c.i + 0.5, y: kRow + 0.5 };
  return { x: c.j + 0.5, y: kRow + 0.5 };
}

/** New cursor after clicking (x, y) on a plane. */
export function cursorFromPlane(series, plane, c, x, y) {
  const clamp = (v, n) => Math.min(n - 1, Math.max(0, Math.floor(v)));
  const k = (row) => (flipK(series) ? series.depth - 1 - clamp(row, series.depth) : clamp(row, series.depth));
  if (plane === 'k') return { ...c, i: clamp(x, series.width), j: clamp(y, series.height) };
  if (plane === 'j') return { ...c, i: clamp(x, series.width), k: k(y) };
  return { ...c, j: clamp(x, series.height), k: k(y) };
}

/** World directions of the image's +x (right) and +y (down) axes, for orientation letters. */
export function planeAxes(series, plane) {
  const down = flipK(series) ? neg(series.normal) : series.normal;
  if (plane === 'k') return { right: series.rowDir, down: series.colDir };
  if (plane === 'j') return { right: series.rowDir, down };
  return { right: series.colDir, down };
}

/** 2D image of one slice: { data: Float32Array, width, height, sx, sy } */
export function extractSlice(series, plane, index) {
  const { width: W, height: H, depth: D, data, sliceSize, spacing } = series;
  const [sx, sy, sz] = spacing;
  const flip = flipK(series);

  if (plane === 'k') {
    const k = Math.min(D - 1, Math.max(0, index));
    return { data: Float32Array.from(data.subarray(k * sliceSize, (k + 1) * sliceSize)), width: W, height: H, sx, sy };
  }
  if (plane === 'j') {
    const j = Math.min(H - 1, Math.max(0, index));
    const out = new Float32Array(W * D);
    for (let row = 0; row < D; row++) {
      const k = flip ? D - 1 - row : row;
      const src = k * sliceSize + j * W;
      for (let i = 0; i < W; i++) out[row * W + i] = data[src + i];
    }
    return { data: out, width: W, height: D, sx, sy: sz };
  }
  const i = Math.min(W - 1, Math.max(0, index));
  const out = new Float32Array(H * D);
  for (let row = 0; row < D; row++) {
    const k = flip ? D - 1 - row : row;
    const base = k * sliceSize + i;
    for (let j = 0; j < H; j++) out[row * H + j] = data[base + j * W];
  }
  return { data: out, width: H, height: D, sx: sy, sy: sz };
}
