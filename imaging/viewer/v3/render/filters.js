// Image enhancement on a 2D slice (Float32Array, row-major). They run on the
// modality values (HU for CT) before windowing, so measurements of the
// unfiltered image stay available.

const clampIdx = (v, n) => (v < 0 ? 0 : v >= n ? n - 1 : v);

/** Separable Gaussian blur; sigma in pixels. */
export function gaussian(src, w, h, sigma = 1) {
  const r = Math.max(1, Math.ceil(sigma * 2.5));
  const kernel = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += kernel[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;

  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let t = -r; t <= r; t++) acc += src[row + clampIdx(x + t, w)] * kernel[t + r];
      tmp[row + x] = acc;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let t = -r; t <= r; t++) acc += tmp[clampIdx(y + t, h) * w + x] * kernel[t + r];
      out[y * w + x] = acc;
    }
  }
  return out;
}

/** Unsharp mask: original + amount * (original - blurred). */
export function sharpen(src, w, h, amount = 1, sigma = 1.2) {
  const blur = gaussian(src, w, h, sigma);
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) out[i] = src[i] + amount * (src[i] - blur[i]);
  return out;
}

/** 3x3 median filter: removes salt-and-pepper / speckle noise while keeping edges. */
export function median3(src, w, h) {
  const out = new Float32Array(src.length);
  const win = new Float32Array(9);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const row = clampIdx(y + dy, h) * w;
        for (let dx = -1; dx <= 1; dx++) win[n++] = src[row + clampIdx(x + dx, w)];
      }
      // insertion sort of 9 values
      for (let i = 1; i < 9; i++) {
        const v = win[i];
        let j = i - 1;
        while (j >= 0 && win[j] > v) win[j + 1] = win[j--];
        win[j + 1] = v;
      }
      out[y * w + x] = win[4];
    }
  }
  return out;
}

/** filters: { denoise: bool, smooth: 0..3, sharpen: 0..3 } */
export function applyFilters(img, filters) {
  let data = img.data;
  const { width: w, height: h } = img;
  if (filters.denoise) data = median3(data, w, h);
  if (filters.smooth > 0) data = gaussian(data, w, h, 0.6 + 0.5 * filters.smooth);
  if (filters.sharpen > 0) data = sharpen(data, w, h, 0.6 * filters.sharpen);
  return data === img.data ? img : { ...img, data };
}
