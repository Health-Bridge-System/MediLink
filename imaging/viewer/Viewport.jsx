import { useEffect, useMemo, useRef, useState } from 'react';
import { applyFilter, circleStats, distanceMm, extractSlice, planeSize, toImageData } from './volume.js';

const ORIENTATION = {
  axial: ['R', 'L', 'A', 'P'],
  coronal: ['R', 'L', 'S', 'I'],
  sagittal: ['A', 'P', 'S', 'I'],
};

// One image panel: draws a slice of the volume and handles the mouse tools.
// Annotation points are stored in the slice's own pixel coordinates.
export default function Viewport({
  volume,
  plane = 'axial',
  index,
  onIndex,
  wl,
  onWl,
  filter = 'none',
  invert = false,
  rotation = 0,
  tool = 'window',
  annotations = [],
  markers = [],
  crosshair = null,
  onPick,
  onMeasure,
  label,
  height = 460,
  view: sharedView,
  onView,
}) {
  const canvasRef = useRef(null);
  const wrapRef = useRef(null);
  const drag = useRef(null);
  const [width, setWidth] = useState(400);
  const [localView, setLocalView] = useState({ zoom: 1, panX: 0, panY: 0 });
  const [draft, setDraft] = useState(null);
  const view = sharedView ?? localView;
  const setView = onView ?? setLocalView;

  const slice = useMemo(() => applyFilter(extractSlice(volume, plane, index), filter), [volume, plane, index, filter]);
  const bitmap = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = slice.width;
    canvas.height = slice.height;
    canvas.getContext('2d').putImageData(toImageData(slice, wl, invert), 0, 0);
    return canvas;
  }, [slice, wl, invert]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(160, Math.floor(entry.contentRect.width))));
    observer.observe(wrapRef.current);
    return () => observer.disconnect();
  }, []);

  // Image pixel -> canvas pixel transform (fit, zoom, pan, rotation, pixel spacing).
  const transform = useMemo(() => {
    const mmW = slice.width * slice.pixelW;
    const mmH = slice.height * slice.pixelH;
    const turned = rotation % 180 !== 0;
    const fit = Math.min(width / (turned ? mmH : mmW), height / (turned ? mmW : mmH)) * 0.96;
    const scale = fit * view.zoom;
    const angle = (rotation * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const toCanvas = (p) => {
      const mx = (p.x - slice.width / 2) * slice.pixelW;
      const my = (p.y - slice.height / 2) * slice.pixelH;
      return { x: width / 2 + view.panX + (mx * cos - my * sin) * scale, y: height / 2 + view.panY + (mx * sin + my * cos) * scale };
    };
    const toImage = (c) => {
      const rx = (c.x - width / 2 - view.panX) / scale;
      const ry = (c.y - height / 2 - view.panY) / scale;
      return { x: (rx * cos + ry * sin) / slice.pixelW + slice.width / 2, y: (-rx * sin + ry * cos) / slice.pixelH + slice.height / 2 };
    };
    return { scale, angle, toCanvas, toImage };
  }, [slice, width, height, view, rotation]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    const origin = transform.toCanvas({ x: slice.width / 2, y: slice.height / 2 });
    ctx.translate(origin.x, origin.y);
    ctx.rotate(transform.angle);
    ctx.scale(transform.scale * slice.pixelW, transform.scale * slice.pixelH);
    ctx.imageSmoothingEnabled = view.zoom < 3;
    ctx.drawImage(bitmap, -slice.width / 2, -slice.height / 2);
    ctx.restore();

    const line = (a, b, color, dash = []) => {
      ctx.strokeStyle = color;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
    };
    const text = (s, p, color = '#ffd66b') => {
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,.8)';
      ctx.strokeText(s, p.x, p.y);
      ctx.fillStyle = color;
      ctx.fillText(s, p.x, p.y);
      ctx.lineWidth = 1.5;
    };
    ctx.lineWidth = 1.5;

    if (crosshair) {
      const v = transform.toCanvas({ x: crosshair.x, y: 0 });
      const v2 = transform.toCanvas({ x: crosshair.x, y: slice.height });
      const h = transform.toCanvas({ x: 0, y: crosshair.y });
      const h2 = transform.toCanvas({ x: slice.width, y: crosshair.y });
      line(v, v2, 'rgba(94,200,255,.75)', [4, 4]);
      line(h, h2, 'rgba(255,140,90,.75)', [4, 4]);
    }

    for (const m of markers) {
      const c = transform.toCanvas(m);
      ctx.strokeStyle = '#ff5b5b';
      ctx.beginPath();
      ctx.arc(c.x, c.y, Math.max(10, (m.radiusPx ?? 6) * transform.scale * slice.pixelW + 6), 0, Math.PI * 2);
      ctx.stroke();
      text(m.label, { x: c.x + 14, y: c.y - 12 }, '#ff8a8a');
    }

    const drawShape = (a, color) => {
      const pts = a.geometry.points.map(transform.toCanvas);
      if (a.type === 'LENGTH' && pts.length === 2) {
        line(pts[0], pts[1], color);
        text(`${a.geometry.value?.toFixed(1)} mm${a.note ? ` · ${a.note}` : ''}`, { x: pts[1].x + 6, y: pts[1].y });
      } else if (a.type === 'ROI' && pts.length === 2) {
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y), 0, Math.PI * 2);
        ctx.stroke();
        text(`${Math.round(a.geometry.value ?? 0)} HU${a.note ? ` · ${a.note}` : ''}`, { x: pts[1].x + 6, y: pts[1].y });
      } else if (a.type === 'ANGLE' && pts.length === 3) {
        line(pts[0], pts[1], color);
        line(pts[1], pts[2], color);
        text(`${a.geometry.value?.toFixed(0)}°`, { x: pts[1].x + 6, y: pts[1].y });
      } else if (pts.length) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, 3.5, 0, Math.PI * 2);
        ctx.fill();
        text(a.note ?? '', { x: pts[0].x + 8, y: pts[0].y + 4 });
      }
    };
    annotations.forEach((a) => drawShape(a, '#ffd66b'));
    if (draft) drawShape(draft, '#7ee0ff');

    // Corner information.
    const total = planeSize(volume, plane);
    text(`${label ?? plane[0].toUpperCase() + plane.slice(1)} · ${index + 1}/${total}`, { x: 10, y: 20 }, '#e6edf5');
    text(`W ${Math.round(wl.width)} L ${Math.round(wl.center)}`, { x: 10, y: height - 12 }, '#e6edf5');
    text(`${Math.round(view.zoom * 100)}%`, { x: width - 48, y: height - 12 }, '#e6edf5');
    if (rotation === 0) {
      const [left, right, top, bottom] = ORIENTATION[plane];
      text(left, { x: 8, y: height / 2 }, '#9fb3c8');
      text(right, { x: width - 16, y: height / 2 }, '#9fb3c8');
      text(top, { x: width / 2 - 4, y: 40 }, '#9fb3c8');
      text(bottom, { x: width / 2 - 4, y: height - 30 }, '#9fb3c8');
    }
  }, [bitmap, transform, width, height, annotations, markers, crosshair, draft, wl, view.zoom, index, plane, volume, label, rotation, slice]);

  const point = (event) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const onPointerDown = (event) => {
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // synthetic events have no active pointer
    }
    const c = point(event);
    const img = transform.toImage(c);
    drag.current = { start: c, last: c, img, button: event.button, wl, view };
    if (tool === 'crosshair' && onPick) onPick(img);
    if (tool === 'length' || tool === 'roi') setDraft({ type: tool === 'length' ? 'LENGTH' : 'ROI', geometry: { points: [img, img], value: 0 } });
  };

  const onPointerMove = (event) => {
    if (!drag.current) return;
    const c = point(event);
    const d = drag.current;
    const dx = c.x - d.start.x;
    const dy = c.y - d.start.y;
    const mode = d.button === 2 ? 'window' : d.button === 1 ? 'pan' : tool;
    if (mode === 'window' && onWl) onWl({ center: d.wl.center + dy * 2, width: Math.max(1, d.wl.width + dx * 4) });
    else if (mode === 'pan') setView({ ...d.view, panX: d.view.panX + dx, panY: d.view.panY + dy });
    else if (mode === 'zoom') setView({ ...d.view, zoom: Math.min(12, Math.max(0.3, d.view.zoom * Math.exp(-dy / 150))) });
    else if (mode === 'crosshair' && onPick) onPick(transform.toImage(c));
    else if (mode === 'length') {
      const end = transform.toImage(c);
      setDraft({ type: 'LENGTH', geometry: { points: [d.img, end], value: distanceMm(slice, d.img, end) } });
    } else if (mode === 'roi') {
      const edge = transform.toImage(c);
      const radius = Math.hypot(edge.x - d.img.x, ((edge.y - d.img.y) * slice.pixelH) / slice.pixelW);
      setDraft({ type: 'ROI', geometry: { points: [d.img, edge], value: circleStats(slice, d.img.x, d.img.y, radius).mean } });
    }
    d.last = c;
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (draft && onMeasure) {
      const [a, b] = draft.geometry.points;
      if (Math.hypot(a.x - b.x, a.y - b.y) > 1) {
        if (draft.type === 'ROI') {
          const radius = Math.hypot(b.x - a.x, ((b.y - a.y) * slice.pixelH) / slice.pixelW);
          const stats = circleStats(slice, a.x, a.y, radius);
          onMeasure({ type: 'ROI', points: [a, b], value: stats.mean, unit: 'HU', extra: `${(stats.areaMm2 / 100).toFixed(2)} cm², SD ${stats.sd.toFixed(0)}` });
        } else {
          onMeasure({ type: 'LENGTH', points: [a, b], value: distanceMm(slice, a, b), unit: 'mm' });
        }
      }
    } else if (tool === 'text' && onMeasure) {
      onMeasure({ type: 'TEXT', points: [d.img] });
    }
    setDraft(null);
  };

  const onWheel = (event) => {
    event.preventDefault();
    if (event.ctrlKey || event.shiftKey) {
      setView({ ...view, zoom: Math.min(12, Math.max(0.3, view.zoom * (event.deltaY > 0 ? 0.9 : 1.1))) });
    } else if (onIndex) {
      onIndex(Math.min(planeSize(volume, plane) - 1, Math.max(0, index + (event.deltaY > 0 ? 1 : -1))));
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  });

  return (
    <div ref={wrapRef} style={{ width: '100%', minWidth: 0 }}>
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height, display: 'block', borderRadius: 8, cursor: tool === 'pan' ? 'grab' : 'crosshair', touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={`${plane} image, slice ${index + 1}`}
      />
    </div>
  );
}
