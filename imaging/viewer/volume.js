// Image processing for the MediLink viewer: slicing a CT volume in three planes,
// window/level, enhancement filters, and CPU volume rendering for the 3D view.
// A volume is { data: Int16Array (Hounsfield units, z-y-x order), nz, ny, nx, sz, sy, sx }.
// Slice 0 is the lowest (most inferior) slice, so the views flip z to show the head up.

export const PRESETS = {
  lung: { label: 'Lung', center: -600, width: 1500 },
  mediastinum: { label: 'Soft tissue', center: 40, width: 400 },
  bone: { label: 'Bone', center: 400, width: 1800 },
  brain: { label: 'Brain', center: 40, width: 80 },
};

export const FILTERS = {
  none: 'None',
  smooth: 'Smooth',
  sharpen: 'Sharpen',
  denoise: 'Noise reduction',
};

export function createVolume(meta, buffer) {
  const [nz, ny, nx] = meta.shape;
  const [sz, sy, sx] = meta.spacing;
  return { data: new Int16Array(buffer), nz, ny, nx, sz, sy, sx, meta };
}

// Returns { values: Float32Array, width, height, pixelW, pixelH } for one plane.
// axial: index = z, image x→x, y→y. coronal: index = y, image x→x, y→z (head up).
// sagittal: index = x, image x→y, y→z (head up).
export function extractSlice(volume, plane, index) {
  const { data, nz, ny, nx, sz, sy, sx } = volume;
  if (plane === 'axial') {
    const z = clamp(index, 0, nz - 1);
    return { values: Float32Array.from(data.subarray(z * ny * nx, (z + 1) * ny * nx)), width: nx, height: ny, pixelW: sx, pixelH: sy };
  }
  if (plane === 'coronal') {
    const y = clamp(index, 0, ny - 1);
    const values = new Float32Array(nx * nz);
    for (let row = 0; row < nz; row++) {
      const z = nz - 1 - row;
      const base = z * ny * nx + y * nx;
      for (let x = 0; x < nx; x++) values[row * nx + x] = data[base + x];
    }
    return { values, width: nx, height: nz, pixelW: sx, pixelH: sz };
  }
  const x = clamp(index, 0, nx - 1);
  const values = new Float32Array(ny * nz);
  for (let row = 0; row < nz; row++) {
    const z = nz - 1 - row;
    for (let y = 0; y < ny; y++) values[row * ny + y] = data[z * ny * nx + y * nx + x];
  }
  return { values, width: ny, height: nz, pixelW: sy, pixelH: sz };
}

export function planeSize(volume, plane) {
  if (plane === 'axial') return volume.nz;
  if (plane === 'coronal') return volume.ny;
  return volume.nx;
}

function convolve3x3(values, width, height, kernel) {
  const out = new Float32Array(values.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const yy = clamp(y + ky, 0, height - 1);
        for (let kx = -1; kx <= 1; kx++) {
          const xx = clamp(x + kx, 0, width - 1);
          sum += values[yy * width + xx] * kernel[(ky + 1) * 3 + kx + 1];
        }
      }
      out[y * width + x] = sum;
    }
  }
  return out;
}

function median3x3(values, width, height) {
  const out = new Float32Array(values.length);
  const window = new Float32Array(9);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let n = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const yy = clamp(y + ky, 0, height - 1);
        for (let kx = -1; kx <= 1; kx++) window[n++] = values[yy * width + clamp(x + kx, 0, width - 1)];
      }
      window.sort();
      out[y * width + x] = window[4];
    }
  }
  return out;
}

const GAUSSIAN = [1, 2, 1, 2, 4, 2, 1, 2, 1].map((v) => v / 16);
const SHARPEN = [0, -1, 0, -1, 5, -1, 0, -1, 0];

// Smooth = Gaussian blur, Sharpen = Laplacian sharpening, Noise reduction = 3x3 median.
export function applyFilter(slice, filter) {
  if (filter === 'smooth') return { ...slice, values: convolve3x3(slice.values, slice.width, slice.height, GAUSSIAN) };
  if (filter === 'sharpen') return { ...slice, values: convolve3x3(slice.values, slice.width, slice.height, SHARPEN) };
  if (filter === 'denoise') return { ...slice, values: median3x3(slice.values, slice.width, slice.height) };
  return slice;
}

// Window/level to an RGBA image.
export function toImageData(slice, { center, width }, invert = false) {
  const image = new ImageData(slice.width, slice.height);
  const low = center - width / 2;
  const scale = 255 / Math.max(1, width);
  const pixels = image.data;
  for (let i = 0; i < slice.values.length; i++) {
    let v = (slice.values[i] - low) * scale;
    v = v < 0 ? 0 : v > 255 ? 255 : v;
    if (invert) v = 255 - v;
    const o = i * 4;
    pixels[o] = pixels[o + 1] = pixels[o + 2] = v;
    pixels[o + 3] = 255;
  }
  return image;
}

// Statistics inside a circle (image pixel coordinates) for the ROI tool.
export function circleStats(slice, cx, cy, radius) {
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  const r2 = radius * radius;
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
      if (x < 0 || y < 0 || x >= slice.width || y >= slice.height) continue;
      const dx = (x - cx) * slice.pixelW;
      const dy = (y - cy) * slice.pixelH;
      if (dx * dx + dy * dy > r2 * slice.pixelW * slice.pixelW) continue;
      const v = slice.values[y * slice.width + x];
      sum += v;
      sumSq += v * v;
      n++;
    }
  }
  const mean = n ? sum / n : 0;
  const area = Math.PI * (radius * slice.pixelW) ** 2;
  return { mean, sd: n ? Math.sqrt(Math.max(0, sumSq / n - mean * mean)) : 0, areaMm2: area, count: n };
}

export function distanceMm(slice, a, b) {
  return Math.hypot((a.x - b.x) * slice.pixelW, (a.y - b.y) * slice.pixelH);
}

// Shrinks the volume (by averaging) so the 3D renderer stays interactive.
export function downsample(volume, maxSide = 128) {
  const f = Math.max(1, Math.ceil(Math.max(volume.ny, volume.nx) / maxSide));
  if (f === 1) return volume;
  const ny = Math.floor(volume.ny / f);
  const nx = Math.floor(volume.nx / f);
  const data = new Int16Array(volume.nz * ny * nx);
  for (let z = 0; z < volume.nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        let sum = 0;
        for (let dy = 0; dy < f; dy++) {
          const row = z * volume.ny * volume.nx + (y * f + dy) * volume.nx + x * f;
          for (let dx = 0; dx < f; dx++) sum += volume.data[row + dx];
        }
        data[z * ny * nx + y * nx + x] = sum / (f * f);
      }
    }
  }
  return { ...volume, data, ny, nx, sy: volume.sy * f, sx: volume.sx * f };
}

// Transfer functions for the composite renderer: HU -> [r, g, b, opacity].
export const RENDER_MODES = {
  mip: { label: 'Maximum intensity (MIP)' },
  bone: { label: 'Bone and soft tissue', tf: (hu) => (hu > 250 ? [1, 0.95, 0.85, 0.12] : hu > 0 ? [0.85, 0.45, 0.4, 0.008] : null) },
  lung: { label: 'Airways and lungs', tf: (hu) => (hu > -980 && hu < -650 ? [0.55, 0.75, 1, 0.02] : hu > 150 ? [1, 0.95, 0.85, 0.06] : hu > -200 && hu < 120 ? [0.95, 0.5, 0.45, 0.012] : null) },
};

// Ray-casts an orthographic view of the volume rotated by azimuth/elevation (degrees).
// Returns ImageData of size x size.
export function renderVolume(volume, { azimuth, elevation, mode = 'mip', window = PRESETS.lung, size = 220 }) {
  const { data, nz, ny, nx, sz, sy, sx } = volume;
  const image = new ImageData(size, size);
  const px = image.data;
  // Physical extents (mm), centred at the origin.
  const ex = nx * sx;
  const ey = ny * sy;
  const ez = nz * sz;
  const radius = Math.sqrt(ex * ex + ey * ey + ez * ez) / 2;
  const a = (azimuth * Math.PI) / 180;
  const e = (elevation * Math.PI) / 180;
  // Camera basis: view direction d, screen axes u (right) and v (up), in volume (x, y, z) mm space.
  const d = [Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e)];
  const u = [Math.cos(a), Math.sin(a), 0];
  const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
  const step = Math.min(sx, sy, sz) * 1.5;
  const steps = Math.ceil((2 * radius) / step);
  const tf = RENDER_MODES[mode]?.tf;
  const low = window.center - window.width / 2;
  const plane = ny * nx;

  for (let j = 0; j < size; j++) {
    const sv = (0.5 - j / size) * 2 * radius;
    for (let i = 0; i < size; i++) {
      const su = (i / size - 0.5) * 2 * radius;
      // Start behind the volume and march towards the viewer.
      let wx = su * u[0] + sv * v[0] - d[0] * radius;
      let wy = su * u[1] + sv * v[1] - d[1] * radius;
      let wz = su * u[2] + sv * v[2] - d[2] * radius;
      let max = -2000;
      let r = 0;
      let g = 0;
      let b = 0;
      let alpha = 0;
      for (let s = 0; s < steps; s++, wx += d[0] * step, wy += d[1] * step, wz += d[2] * step) {
        const x = Math.floor(wx / sx + nx / 2);
        const y = Math.floor(-wy / sy + ny / 2);
        const z = Math.floor(wz / sz + nz / 2);
        if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue;
        const hu = data[z * plane + y * nx + x];
        if (!tf) {
          if (hu > max) max = hu;
          continue;
        }
        const c = tf(hu);
        if (!c) continue;
        const w = (1 - alpha) * c[3];
        r += c[0] * w;
        g += c[1] * w;
        b += c[2] * w;
        alpha += w;
        if (alpha > 0.97) break;
      }
      const o = (j * size + i) * 4;
      if (!tf) {
        const value = clamp(((max - low) / window.width) * 255, 0, 255);
        px[o] = px[o + 1] = px[o + 2] = value;
      } else {
        px[o] = clamp(r * 255 + (1 - alpha) * 12, 0, 255);
        px[o + 1] = clamp(g * 255 + (1 - alpha) * 14, 0, 255);
        px[o + 2] = clamp(b * 255 + (1 - alpha) * 18, 0, 255);
      }
      px[o + 3] = 255;
    }
  }
  return image;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
