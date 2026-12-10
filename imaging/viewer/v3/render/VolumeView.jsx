import { useEffect, useMemo, useRef, useState } from 'react';
import { VolumeRenderer } from './VolumeRenderer.js';

// 3D view: drag to rotate, wheel to zoom. Presets pick the render mode and
// transfer function; the sliders tune threshold and opacity.

const CT_RANGE = [-1000, 2000];
const hu = (v) => (v - CT_RANGE[0]) / (CT_RANGE[1] - CT_RANGE[0]);

function presetsFor(series) {
  if (series.modality === 'CT') {
    return {
      Bone: { mode: 'vr', tf: 'bone', low: hu(200), high: 1, opacity: 1 },
      'Skin & bone': { mode: 'vr', tf: 'tissue', low: hu(-500), high: 1, opacity: 1 },
      'Bone surface': { mode: 'iso', tf: 'bone', low: hu(250), high: 1, opacity: 1 },
      MIP: { mode: 'mip', tf: 'grey', low: hu(-200), high: hu(1200), opacity: 1 },
    };
  }
  return {
    MIP: { mode: 'mip', tf: 'grey', low: 0.05, high: 0.9, opacity: 1 },
    Volume: { mode: 'vr', tf: 'grey', low: 0.25, high: 1, opacity: 1.2 },
    Surface: { mode: 'iso', tf: 'grey', low: 0.3, high: 1, opacity: 1 },
  };
}

function rangeFor(series) {
  if (series.modality === 'CT') return CT_RANGE;
  // robust range for MR / others
  const { data } = series;
  const step = Math.max(1, Math.floor(data.length / 40000));
  const s = [];
  for (let i = 0; i < data.length; i += step) s.push(data[i]);
  s.sort((a, b) => a - b);
  return [s[Math.floor(0.01 * (s.length - 1))], s[Math.floor(0.995 * (s.length - 1))]];
}

export default function VolumeView({ series, canvasRef: externalCanvasRef, active, onActivate }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const renderer = useRef(null);
  const frame = useRef(0);
  const drag = useRef(null);
  const presets = useMemo(() => presetsFor(series), [series]);
  const [presetName, setPresetName] = useState(Object.keys(presets)[0]);
  const [params, setParams] = useState(presets[presetName]);
  const [cam, setCam] = useState({ yaw: 0, pitch: 0, zoom: 1 });
  const [error, setError] = useState(null);

  useEffect(() => {
    const first = Object.keys(presets)[0];
    setPresetName(first);
    setParams(presets[first]);
  }, [presets]);

  useEffect(() => {
    try {
      renderer.current = new VolumeRenderer(canvasRef.current);
      renderer.current.setVolume(series, rangeFor(series));
      setError(null);
    } catch (err) {
      setError(err.message);
      renderer.current = null;
    }
    if (externalCanvasRef) externalCanvasRef.current = canvasRef.current;
    return () => renderer.current?.dispose();
  }, [series, externalCanvasRef]);

  const latest = useRef(null);
  latest.current = { cam, params };
  const draw = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => renderer.current?.render(latest.current.cam, latest.current.params));
  };

  useEffect(() => {
    renderer.current?.setTransfer(params.tf, params.low);
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, series]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(draw, [cam]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const ro = new ResizeObserver(() => {
      const c = canvasRef.current;
      // Ray casting is per pixel; render at CSS resolution to stay interactive.
      c.width = Math.max(1, Math.round(wrap.clientWidth));
      c.height = Math.max(1, Math.round(wrap.clientHeight));
      draw();
    });
    ro.observe(wrap);
    const onWheel = (e) => {
      e.preventDefault();
      setCam((c) => ({ ...c, zoom: Math.min(6, Math.max(0.4, c.zoom * (e.deltaY > 0 ? 0.92 : 1.08))) }));
    };
    wrap.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro.disconnect();
      wrap.removeEventListener('wheel', onWheel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = (name) => {
    setPresetName(name);
    setParams(presets[name]);
  };

  return (
    <div className="v3-volume">
      <div
        ref={wrapRef}
        className={`v3-port${active ? ' active' : ''}`}
        style={{ '--port-accent': '#c58cff' }}
        onPointerDown={(e) => {
          onActivate?.();
          drag.current = { x: e.clientX, y: e.clientY, cam };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          setCam({ ...d.cam, yaw: d.cam.yaw + (e.clientX - d.x) * 0.5, pitch: Math.max(-89, Math.min(89, d.cam.pitch + (e.clientY - d.y) * 0.5)) });
        }}
        onPointerUp={() => (drag.current = null)}
      >
        <canvas ref={canvasRef} style={{ cursor: 'move' }} />
        <div className="v3-corner tl">
          3D · {presetName}
          <br />
          {series.width}×{series.height}×{series.depth}
        </div>
        <div className="v3-corner bl">
          Yaw {Math.round(cam.yaw)}° · Pitch {Math.round(cam.pitch)}° · {cam.zoom.toFixed(2)}×
        </div>
        {error && <div className="v3-error">3D unavailable: {error}</div>}
      </div>
      <div className="v3-volume-tools">
        <div className="v3-chips">
          {Object.keys(presets).map((name) => (
            <button key={name} className={`tool-btn${presetName === name ? ' on' : ''}`} onClick={() => choose(name)}>
              {name}
            </button>
          ))}
          <button className="tool-btn" onClick={() => setCam({ yaw: 0, pitch: 0, zoom: 1 })}>
            Front
          </button>
          <button className="tool-btn" onClick={() => setCam((c) => ({ ...c, yaw: 90, pitch: 0 }))}>
            Side
          </button>
          <button className="tool-btn" onClick={() => setCam((c) => ({ ...c, yaw: 0, pitch: 89 }))}>
            Top
          </button>
        </div>
        <label className="small">
          {params.mode === 'mip' ? 'Window low' : 'Threshold'} {Math.round(params.low * 100)}%
          <input type="range" min="0" max="1" step="0.005" value={params.low} onChange={(e) => setParams({ ...params, low: Number(e.target.value) })} />
        </label>
        {params.mode === 'mip' && (
          <label className="small">
            Window high {Math.round(params.high * 100)}%
            <input type="range" min="0" max="1" step="0.005" value={params.high} onChange={(e) => setParams({ ...params, high: Number(e.target.value) })} />
          </label>
        )}
        {params.mode === 'vr' && (
          <label className="small">
            Opacity {params.opacity.toFixed(2)}
            <input type="range" min="0.1" max="3" step="0.05" value={params.opacity} onChange={(e) => setParams({ ...params, opacity: Number(e.target.value) })} />
          </label>
        )}
      </div>
    </div>
  );
}
