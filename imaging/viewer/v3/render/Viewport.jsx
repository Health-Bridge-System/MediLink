import { useCallback, useEffect, useRef, useState } from 'react';
import { windowToImageData } from './lut.js';
import { letter } from './mpr.js';
import { angleDeg, ellipseStats, fmt, lengthMm } from './measure.js';

// One 2D viewport: draws a slice with window/level, zoom, pan, rotation and
// flip, and handles the mouse tools. Annotations are kept in image pixel
// coordinates so they stay attached to anatomy whatever the view.

const COLORS = { saved: '#e0b45a', draft: '#8fd4b0', marker: '#ff8a5c' };

export function annotationLabel(a) {
  if (a.type === 'LENGTH') return `${fmt(a.value)} mm`;
  if (a.type === 'ANGLE') return `${fmt(a.value)}°`;
  if (a.type === 'ROI') return `${fmt(a.value, 0)} mm²${a.note ? ` · ${a.note}` : ''}`;
  return a.note ?? '';
}

export default function Viewport({
  image,
  raw,
  wl,
  invert,
  view,
  onView,
  tool,
  cursor,
  crossColors,
  annotations = [],
  markers = [],
  overlay,
  onSlice,
  onCursor,
  onAnnotate,
  onWl,
  noteText,
  corners = {},
  axes,
  unit = '',
  active,
  onActivate,
  accent = '#8fb3d4',
  canvasRef: externalCanvasRef,
}) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const offRef = useRef(null);
  const drag = useRef(null);
  const frame = useRef(0);
  const props = useRef({});
  const [draft, setDraft] = useState(null);
  const [probe, setProbe] = useState(null);
  props.current = { image, raw, view, cursor, crossColors, annotations, markers, overlay, draft, accent };

  const matrix = useCallback(() => {
    const { image: img, view: v } = props.current;
    const c = canvasRef.current;
    const dpr = window.devicePixelRatio || 1;
    const fit = Math.min(c.width / (img.width * img.sx), c.height / (img.height * img.sy)) * 0.94;
    return new DOMMatrix()
      .translate(c.width / 2 + v.panX * dpr, c.height / 2 + v.panY * dpr)
      .rotate(v.rotation)
      .scale(v.zoom * fit * img.sx * (v.flipH ? -1 : 1), v.zoom * fit * img.sy)
      .translate(-img.width / 2, -img.height / 2);
  }, []);

  const draw = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const c = canvasRef.current;
      const off = offRef.current;
      if (!c || !off) return;
      const p = props.current;
      const ctx = c.getContext('2d');
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, c.width, c.height);

      const m = matrix();
      ctx.setTransform(m);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(off, 0, 0);
      if (p.overlay) {
        ctx.globalAlpha = 0.85;
        ctx.drawImage(p.overlay, 0, 0, p.image.width, p.image.height);
        ctx.globalAlpha = 1;
      }

      const line = (pts, color, width = 1.6, dash = []) => {
        ctx.setTransform(m);
        ctx.beginPath();
        pts.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.setLineDash(dash.map((d) => d * dpr));
        ctx.strokeStyle = color;
        ctx.lineWidth = width * dpr;
        ctx.stroke();
        ctx.setLineDash([]);
      };
      const label = (pt, text, color) => {
        const s = m.transformPoint(pt);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.font = `${12 * dpr}px "JetBrains Mono", monospace`;
        ctx.lineWidth = 3 * dpr;
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.strokeText(text, s.x + 8 * dpr, s.y - 8 * dpr);
        ctx.fillStyle = color;
        ctx.fillText(text, s.x + 8 * dpr, s.y - 8 * dpr);
      };
      const handles = (pts, color) => {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = color;
        for (const pt of pts) {
          const s = m.transformPoint(pt);
          ctx.beginPath();
          ctx.arc(s.x, s.y, 3 * dpr, 0, Math.PI * 2);
          ctx.fill();
        }
      };
      const ellipse = (a, b, color, dash) => {
        ctx.setTransform(m);
        ctx.beginPath();
        ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2 || 0.01, Math.abs(b.y - a.y) / 2 || 0.01, 0, 0, Math.PI * 2);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.setLineDash((dash ?? []).map((d) => d * dpr));
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6 * dpr;
        ctx.stroke();
        ctx.setLineDash([]);
      };

      // Crosshair of the other two planes
      if (p.cursor) {
        const { x, y } = p.cursor;
        line([{ x, y: 0 }, { x, y: p.image.height }], p.crossColors?.v ?? '#5ab0ff', 1, [6, 4]);
        line([{ x: 0, y }, { x: p.image.width, y }], p.crossColors?.h ?? '#ffd25a', 1, [6, 4]);
      }

      // CDSS findings
      for (const mk of p.markers) {
        const r = Math.max(mk.r ?? 8, 4);
        ellipse({ x: mk.x - r, y: mk.y - r }, { x: mk.x + r, y: mk.y + r }, COLORS.marker, [4, 3]);
        label({ x: mk.x + r * 0.7, y: mk.y - r * 0.7 }, mk.label, COLORS.marker);
      }

      const all = [...p.annotations, ...(p.draft ? [{ ...p.draft, isDraft: true }] : [])];
      for (const a of all) {
        const color = a.isDraft ? COLORS.draft : a.saved ? COLORS.saved : p.accent;
        if (a.type === 'ROI') ellipse(a.points[0], a.points[1], color);
        else if (a.type === 'TEXT') handles(a.points, color);
        else line(a.points, color);
        if (a.type !== 'ROI') handles(a.points, color);
        const text = a.isDraft ? draftLabel(a, p.image, p.raw) : annotationLabel(a);
        if (text) label(a.points.at(-1), text, color);
      }
    });
  }, [matrix]);

  // Window the slice into an offscreen canvas only when pixels or W/L change.
  useEffect(() => {
    if (!image) return;
    if (!offRef.current) offRef.current = document.createElement('canvas');
    const off = offRef.current;
    off.width = image.width;
    off.height = image.height;
    const ctx = off.getContext('2d');
    ctx.putImageData(windowToImageData(image.data, ctx.createImageData(image.width, image.height), { ...wl, invert }), 0, 0);
    draw();
  }, [image, wl, invert, draw]);

  useEffect(draw, [draw, view, cursor, annotations, markers, overlay, draft]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const ro = new ResizeObserver(() => {
      const c = canvasRef.current;
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.max(1, Math.round(wrap.clientWidth * dpr));
      c.height = Math.max(1, Math.round(wrap.clientHeight * dpr));
      draw();
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [draw]);

  useEffect(() => {
    if (externalCanvasRef) externalCanvasRef.current = canvasRef.current;
  });

  // Wheel scrolls slices; Ctrl + wheel zooms.
  useEffect(() => {
    const el = canvasRef.current;
    const onWheel = (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const v = props.current.view;
        onView({ ...v, zoom: Math.min(12, Math.max(0.25, v.zoom * (e.deltaY > 0 ? 0.9 : 1.1))) });
      } else onSlice?.(Math.sign(e.deltaY));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [onSlice, onView]);

  const toImage = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const pt = matrix().inverse().transformPoint({ x: (e.clientX - rect.left) * dpr, y: (e.clientY - rect.top) * dpr });
    return { x: Math.round(pt.x * 10) / 10, y: Math.round(pt.y * 10) / 10 };
  };

  const finish = (d) => {
    setDraft(null);
    if (!d) return;
    const { sx, sy } = image;
    if (d.type === 'LENGTH') {
      const value = lengthMm(d.points, sx, sy);
      if (value > 0.5) onAnnotate?.({ type: 'LENGTH', points: d.points, value: +value.toFixed(1), unit: 'mm' });
    } else if (d.type === 'ROI') {
      const s = ellipseStats(d.points, raw ?? image);
      if (s.n > 3) {
        onAnnotate?.({
          type: 'ROI',
          points: d.points,
          value: +s.areaMm2.toFixed(1),
          unit: 'mm2',
          note: `mean ${fmt(s.mean)} ± ${fmt(s.sd)}${unit ? ` ${unit}` : ''} (${fmt(s.min, 0)}…${fmt(s.max, 0)})`,
        });
      }
    } else if (d.type === 'ANGLE' && d.points.length === 3) {
      onAnnotate?.({ type: 'ANGLE', points: d.points, value: +angleDeg(d.points, sx, sy).toFixed(1), unit: 'deg' });
    }
  };

  const onPointerDown = (e) => {
    onActivate?.();
    wrapRef.current.focus({ preventScroll: true });
    const mode = e.button === 2 ? 'wl' : e.button === 1 ? 'pan' : tool;
    const p = toImage(e);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (mode === 'wl') drag.current = { mode, x: e.clientX, y: e.clientY, wl };
    else if (mode === 'pan') drag.current = { mode, x: e.clientX, y: e.clientY, view };
    else if (mode === 'zoom') drag.current = { mode, y: e.clientY, view };
    else if (mode === 'crosshair') {
      drag.current = { mode };
      onCursor?.(p.x, p.y);
    } else if (mode === 'length' || mode === 'roi') {
      drag.current = { mode };
      setDraft({ type: mode === 'roi' ? 'ROI' : 'LENGTH', points: [p, p] });
    } else if (mode === 'angle') {
      if (draft?.type === 'ANGLE' && draft.stage === 2) finish({ ...draft, points: [draft.points[0], draft.points[1], p] });
      else {
        drag.current = { mode };
        setDraft({ type: 'ANGLE', points: [p, p], stage: 1 });
      }
    } else if (mode === 'text' && noteText?.trim()) {
      onAnnotate?.({ type: 'TEXT', points: [p], note: noteText.trim() });
    }
  };

  const onPointerMove = (e) => {
    const p = toImage(e);
    const src = raw ?? image;
    if (src && p.x >= 0 && p.y >= 0 && p.x < src.width && p.y < src.height) {
      setProbe({ x: Math.floor(p.x), y: Math.floor(p.y), v: src.data[Math.floor(p.y) * src.width + Math.floor(p.x)] });
    } else setProbe(null);

    if (draft?.type === 'ANGLE' && draft.stage === 2) {
      setDraft({ ...draft, points: [draft.points[0], draft.points[1], p] });
      return;
    }
    const d = drag.current;
    if (!d) return;
    if (d.mode === 'wl') {
      const k = Math.max(1, d.wl.width) / 300;
      onWl?.({ width: Math.max(1, d.wl.width + (e.clientX - d.x) * k), level: d.wl.level - (e.clientY - d.y) * k });
    } else if (d.mode === 'pan') onView({ ...d.view, panX: d.view.panX + e.clientX - d.x, panY: d.view.panY + e.clientY - d.y });
    else if (d.mode === 'zoom') onView({ ...d.view, zoom: Math.min(12, Math.max(0.25, d.view.zoom * Math.exp((d.y - e.clientY) / 200))) });
    else if (d.mode === 'crosshair') onCursor?.(p.x, p.y);
    else if (draft && (d.mode === 'length' || d.mode === 'roi' || d.mode === 'angle')) setDraft({ ...draft, points: [draft.points[0], p] });
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || !draft) return;
    if (d.mode === 'length' || d.mode === 'roi') finish(draft);
    else if (d.mode === 'angle' && draft.stage === 1) {
      const [a, b] = draft.points;
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1) setDraft(null);
      else setDraft({ ...draft, stage: 2, points: [a, b, b] });
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowUp' || e.key === 'PageUp') onSlice?.(-1);
    else if (e.key === 'ArrowDown' || e.key === 'PageDown') onSlice?.(1);
    else if (e.key === 'Escape') setDraft(null);
    else return;
    e.preventDefault();
  };

  // Orientation letters for the current rotation / flip.
  let marks = null;
  if (axes) {
    const t = (view.rotation * Math.PI) / 180;
    const fx = view.flipH ? -1 : 1;
    const mix = (a, b) => [0, 1, 2].map((i) => a * axes.right[i] + b * axes.down[i]);
    const right = mix(fx * Math.cos(t), -Math.sin(t));
    const down = mix(fx * Math.sin(t), Math.cos(t));
    marks = { right: letter(right), left: letter(right.map((v) => -v)), down: letter(down), up: letter(down.map((v) => -v)) };
  }

  const cursorStyle = { wl: 'ns-resize', pan: 'grab', zoom: 'zoom-in', crosshair: 'crosshair', length: 'crosshair', angle: 'crosshair', roi: 'crosshair', text: 'text' }[tool];

  return (
    <div ref={wrapRef} className={`v3-port${active ? ' active' : ''}`} tabIndex={0} onKeyDown={onKeyDown} style={{ '--port-accent': accent }}>
      <canvas
        ref={canvasRef}
        style={{ cursor: cursorStyle }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setProbe(null)}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div className="v3-corner tl">{corners.tl}</div>
      <div className="v3-corner tr">{corners.tr}</div>
      <div className="v3-corner bl">{corners.bl}</div>
      <div className="v3-corner br">{probe ? `(${probe.x}, ${probe.y}) ${fmt(probe.v, unit === 'HU' ? 0 : 1)} ${unit}` : corners.br}</div>
      {marks && (
        <>
          <span className="v3-mark top">{marks.up}</span>
          <span className="v3-mark bottom">{marks.down}</span>
          <span className="v3-mark left">{marks.left}</span>
          <span className="v3-mark right">{marks.right}</span>
        </>
      )}
    </div>
  );
}

function draftLabel(d, img, raw) {
  if (d.type === 'LENGTH') return `${fmt(lengthMm(d.points, img.sx, img.sy))} mm`;
  if (d.type === 'ANGLE' && d.points.length === 3) return `${fmt(angleDeg(d.points, img.sx, img.sy))}°`;
  if (d.type === 'ROI') return `${fmt(ellipseStats(d.points, raw ?? img).areaMm2, 0)} mm²`;
  return '';
}
