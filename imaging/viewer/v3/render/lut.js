// Window / level: maps modality values to screen grey levels.

export const PRESETS = {
  CT: [
    { name: 'Lung', width: 1500, level: -600 },
    { name: 'Mediastinum', width: 400, level: 40 },
    { name: 'Bone', width: 1800, level: 400 },
    { name: 'Brain', width: 80, level: 40 },
    { name: 'Abdomen', width: 400, level: 60 },
  ],
};

export function presetsFor(series) {
  return [{ name: 'DICOM', ...series.defaultWindow }, ...(PRESETS[series.modality] ?? []), { name: 'Full range', width: Math.max(1, series.max - series.min), level: (series.max + series.min) / 2 }];
}

/** Writes grey levels into an ImageData of the same size. */
export function windowToImageData(data, imageData, { width, level, invert }) {
  const out = imageData.data;
  const lo = level - width / 2;
  const scale = 255 / Math.max(width, 1e-6);
  for (let i = 0, o = 0; i < data.length; i++, o += 4) {
    let g = (data[i] - lo) * scale;
    g = g < 0 ? 0 : g > 255 ? 255 : g;
    if (invert) g = 255 - g;
    out[o] = out[o + 1] = out[o + 2] = g;
    out[o + 3] = 255;
  }
  return imageData;
}
