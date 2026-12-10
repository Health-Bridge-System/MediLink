// Measurements in physical units. Points are image coordinates (pixels);
// sx / sy are the pixel sizes in mm.

export function lengthMm([a, b], sx, sy) {
  return Math.hypot((b.x - a.x) * sx, (b.y - a.y) * sy);
}

/** Angle at the middle point, in degrees. */
export function angleDeg([a, v, b], sx, sy) {
  const u = [(a.x - v.x) * sx, (a.y - v.y) * sy];
  const w = [(b.x - v.x) * sx, (b.y - v.y) * sy];
  const cos = (u[0] * w[0] + u[1] * w[1]) / (Math.hypot(...u) * Math.hypot(...w) || 1);
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

/** Ellipse inscribed in the box of two corner points: area and pixel statistics. */
export function ellipseStats([a, b], img) {
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const rx = Math.abs(b.x - a.x) / 2;
  const ry = Math.abs(b.y - a.y) / 2;
  const areaMm2 = Math.PI * rx * ry * img.sx * img.sy;
  let n = 0;
  let sum = 0;
  let sum2 = 0;
  let min = Infinity;
  let max = -Infinity;
  if (rx >= 0.5 && ry >= 0.5) {
    for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(img.height - 1, Math.ceil(cy + ry)); y++) {
      for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(img.width - 1, Math.ceil(cx + rx)); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy > 1) continue;
        const v = img.data[y * img.width + x];
        n++;
        sum += v;
        sum2 += v * v;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
  }
  const mean = n ? sum / n : 0;
  const sd = n ? Math.sqrt(Math.max(0, sum2 / n - mean * mean)) : 0;
  return { areaMm2, mean, sd, min: n ? min : 0, max: n ? max : 0, n };
}

export const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');
