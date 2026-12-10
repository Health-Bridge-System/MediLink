import { useEffect, useMemo, useRef, useState } from 'react';
import Viewport from './Viewport.jsx';
import { FILTERS, PRESETS, RENDER_MODES, createVolume, downsample, planeSize, renderVolume } from './volume.js';

const OHIF_URL = (import.meta.env.VITE_OHIF_URL || 'http://localhost:3001').replace(/\/$/, '');

const DARK_BTN = { color: '#dbe4ee', background: '#161c25', border: '1px solid #2b3442' };

const MODES = [
  ['stack', 'Stack'],
  ['mpr', 'MPR'],
  ['3d', '3D'],
  ['compare', 'Compare'],
];

const TOOLS = [
  ['window', 'Window/level'],
  ['pan', 'Pan'],
  ['zoom', 'Zoom'],
  ['length', 'Length'],
  ['roi', 'ROI (HU)'],
  ['text', 'Note'],
];

function useVolume(api, seriesId) {
  const [state, setState] = useState({ volume: null, error: null, loading: false });
  useEffect(() => {
    if (!seriesId) return undefined;
    let alive = true;
    setState({ volume: null, error: null, loading: true });
    api
      .getVolume(`/imaging/series/${seriesId}/volume`)
      .then(({ meta, buffer }) => alive && setState({ volume: createVolume(meta, buffer), error: null, loading: false }))
      .catch((err) => alive && setState({ volume: null, error: err.message, loading: false }));
    return () => {
      alive = false;
    };
  }, [api, seriesId]);
  return state;
}

function initialWindow(volume) {
  const [center, width] = volume?.meta?.window ?? [];
  return center !== undefined && width > 1 ? { center, width } : PRESETS.lung;
}

// The MediLink diagnostic viewer: real DICOM from the PACS as a Hounsfield volume,
// with stack tools, filters, MPR, 3D volume rendering and side-by-side comparison.
export default function MedilinkViewer({ study, patient, api, user, canAnnotate, toast, onChanged }) {
  const series = study.series;
  const [seriesId, setSeriesId] = useState(() => [...series].sort((a, b) => (b.numInstances ?? 0) - (a.numInstances ?? 0))[0]?.id);
  const { volume, error, loading } = useVolume(api, seriesId);
  const [mode, setMode] = useState('stack');
  const [tool, setTool] = useState('window');
  const [wl, setWl] = useState(PRESETS.lung);
  const [filter, setFilter] = useState('none');
  const [invert, setInvert] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [view, setView] = useState({ zoom: 1, panX: 0, panY: 0 });
  const [cursor, setCursor] = useState({ x: 0, y: 0, z: 0 });
  const [showCdss, setShowCdss] = useState(true);

  useEffect(() => {
    if (!volume) return;
    setWl(initialWindow(volume));
    setCursor({ x: Math.floor(volume.nx / 2), y: Math.floor(volume.ny / 2), z: Math.floor(volume.nz / 2) });
  }, [volume]);

  const activeSeries = series.find((s) => s.id === seriesId);
  const annotations = activeSeries?.annotations ?? [];
  const nodules = study.cdssResults?.[0]?.details?.nodules ?? [];

  const onPlane = (plane, index) =>
    annotations.filter((a) => (a.geometry.plane ?? 'axial') === plane && (a.geometry.slice ?? -1) === index);

  const markersFor = (plane, index) => {
    if (!showCdss || !volume) return [];
    return nodules
      .filter((n) => plane === 'axial' && Math.abs(n.slice - index) <= Math.max(1, Math.round(n.diameter_mm / 2 / volume.sz)))
      .map((n, i) => ({ x: n.x, y: n.y, radiusPx: n.diameter_mm / 2 / volume.sx, label: `CDSS nodule ${i + 1}: ${n.diameter_mm} mm` }));
  };

  const saveMeasurement = async (plane, index, m) => {
    let note = m.extra ?? '';
    if (m.type === 'TEXT') {
      note = window.prompt('Note for this point') ?? '';
      if (!note.trim()) return;
    } else {
      const label = window.prompt('Label for this measurement (optional)', '');
      if (label === null) return;
      note = [label.trim(), m.extra].filter(Boolean).join(' · ');
    }
    try {
      await api.post(`/imaging/series/${seriesId}/annotations`, {
        type: m.type,
        geometry: {
          points: m.points.map((p) => ({ x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)) })),
          ...(m.value !== undefined && { value: Number(m.value.toFixed(2)) }),
          ...(m.unit && { unit: m.unit }),
          slice: index,
          plane,
        },
        ...(note && { note: note.slice(0, 1000) }),
      });
      toast?.success('Annotation saved to the patient record');
      onChanged?.();
    } catch (err) {
      toast?.error('Could not save the annotation', err.message);
    }
  };

  const removeAnnotation = async (id) => {
    try {
      await api.del(`/imaging/annotations/${id}`);
      onChanged?.();
    } catch (err) {
      toast?.error('Could not delete the annotation', err.message);
    }
  };

  const common = { volume, wl, onWl: setWl, filter, invert };

  return (
    <section className="card" aria-label="MediLink DICOM viewer">
      <div className="card-head" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h3>DICOM viewer</h3>
          <div className="small muted">
            {patient.fullName} · {activeSeries?.description || 'Series'} · {volume ? `${volume.nz} slices, ${volume.nx}×${volume.ny}` : '…'}
          </div>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <div className="segmented" role="tablist">
            {MODES.map(([key, name]) => (
              <button key={key} className={mode === key ? 'on' : ''} onClick={() => setMode(key)} role="tab" aria-selected={mode === key}>
                {name}
              </button>
            ))}
          </div>
          <a
            className="btn btn-ghost btn-sm"
            href={`${OHIF_URL}/viewer?StudyInstanceUIDs=${encodeURIComponent(study.dicomStudyUid)}`}
            target="_blank"
            rel="noreferrer"
          >
            Open in OHIF ↗
          </a>
        </div>
      </div>

      <div className="card-body" style={{ background: '#0d1117', borderRadius: '0 0 14px 14px', color: '#dbe4ee' }}>
        <Toolbar
          {...{ mode, tool, setTool, wl, setWl, filter, setFilter, invert, setInvert, rotation, setRotation, setView, series, seriesId, setSeriesId, canAnnotate }}
          showCdss={showCdss}
          setShowCdss={nodules.length ? setShowCdss : null}
        />

        {loading && <div style={{ padding: 60, textAlign: 'center' }}>Loading images from the PACS…</div>}
        {error && <div style={{ padding: 40, textAlign: 'center', color: '#ff9b9b' }}>{error}</div>}

        {volume && mode === 'stack' && (
          <Viewport
            {...common}
            index={cursor.z}
            onIndex={(z) => setCursor({ ...cursor, z })}
            rotation={rotation}
            tool={canAnnotate ? tool : ['length', 'roi', 'text'].includes(tool) ? 'window' : tool}
            annotations={onPlane('axial', cursor.z)}
            markers={markersFor('axial', cursor.z)}
            onMeasure={canAnnotate ? (m) => saveMeasurement('axial', cursor.z, m) : undefined}
            view={view}
            onView={setView}
            height={520}
          />
        )}

        {volume && mode === 'stack' && (
          <SliceSlider value={cursor.z} max={volume.nz - 1} onChange={(z) => setCursor({ ...cursor, z })} />
        )}

        {volume && mode === 'mpr' && <MprView common={common} cursor={cursor} setCursor={setCursor} markersFor={markersFor} />}
        {volume && mode === '3d' && <VolumeView volume={volume} wl={wl} />}
        {volume && mode === 'compare' && (
          <CompareView api={api} study={study} patient={patient} common={common} cursor={cursor} setCursor={setCursor} tool={tool} />
        )}

        {annotations.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div className="small strong" style={{ marginBottom: 6 }}>
              Saved annotations ({annotations.length})
            </div>
            {annotations.map((a) => (
              <div key={a.id} className="small" style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '4px 0', borderTop: '1px solid #222a35' }}>
                <button
                  className="btn btn-ghost btn-sm"
                  style={DARK_BTN}
                  onClick={() => {
                    setMode('stack');
                    setCursor({ ...cursor, z: a.geometry.slice ?? cursor.z });
                  }}
                >
                  Slice {(a.geometry.slice ?? 0) + 1}
                </button>
                <span style={{ flex: 1 }}>
                  {a.type === 'LENGTH' && `${a.geometry.value?.toFixed(1)} mm`}
                  {a.type === 'ROI' && `${Math.round(a.geometry.value ?? 0)} HU`}
                  {a.note ? ` · ${a.note}` : ''} <span style={{ color: '#8b9bb0' }}>— {a.staff?.fullName}</span>
                </span>
                {user?.staffId === a.staffId && (
                  <button className="btn btn-ghost btn-sm" style={{ color: '#ff9b9b' }} onClick={() => removeAnnotation(a.id)}>
                    Delete
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <p className="small" style={{ margin: '12px 0 0', color: '#8b9bb0' }}>
          Scroll to change slice · Ctrl/Shift + scroll to zoom · right-drag for window/level · middle-drag to pan.
          {canAnnotate ? ' Length, ROI and Note tools save annotations to the patient record.' : ''}
        </p>
      </div>
    </section>
  );
}

function Toolbar({ mode, tool, setTool, wl, setWl, filter, setFilter, invert, setInvert, rotation, setRotation, setView, series, seriesId, setSeriesId, canAnnotate, showCdss, setShowCdss }) {
  const dark = { background: '#161c25', color: '#dbe4ee', borderColor: '#2b3442' };
  const preset = Object.entries(PRESETS).find(([, p]) => p.center === wl.center && p.width === wl.width)?.[0] ?? '';
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12, alignItems: 'center' }}>
      {series.length > 1 && (
        <select className="select" style={{ ...dark, width: 'auto' }} value={seriesId} onChange={(e) => setSeriesId(Number(e.target.value))} aria-label="Series">
          {series.map((s) => (
            <option key={s.id} value={s.id}>
              {s.description || `Series ${s.id}`} ({s.numInstances})
            </option>
          ))}
        </select>
      )}
      {(mode === 'stack' || mode === 'compare') && (
        <select className="select" style={{ ...dark, width: 'auto' }} value={tool} onChange={(e) => setTool(e.target.value)} aria-label="Mouse tool">
          {TOOLS.filter(([key]) => canAnnotate || !['length', 'roi', 'text'].includes(key)).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      )}
      <select
        className="select"
        style={{ ...dark, width: 'auto' }}
        value={preset}
        onChange={(e) => e.target.value && setWl(PRESETS[e.target.value])}
        aria-label="Window preset"
      >
        <option value="">Custom window</option>
        {Object.entries(PRESETS).map(([key, p]) => (
          <option key={key} value={key}>
            {p.label} ({p.width}/{p.center})
          </option>
        ))}
      </select>
      {mode !== '3d' && (
        <select className="select" style={{ ...dark, width: 'auto' }} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Image filter">
          {Object.entries(FILTERS).map(([key, name]) => (
            <option key={key} value={key}>
              Filter: {name}
            </option>
          ))}
        </select>
      )}
      {mode !== '3d' && (
        <button className="btn btn-ghost btn-sm" style={DARK_BTN} onClick={() => setInvert(!invert)}>
          {invert ? 'Normal' : 'Invert'}
        </button>
      )}
      {mode === 'stack' && (
        <>
          <button className="btn btn-ghost btn-sm" style={DARK_BTN} onClick={() => setRotation((rotation + 90) % 360)}>
            Rotate 90°
          </button>
          <button className="btn btn-ghost btn-sm" style={DARK_BTN} onClick={() => setView({ zoom: 1, panX: 0, panY: 0 }) || setRotation(0)}>
            Reset
          </button>
        </>
      )}
      {setShowCdss && mode !== '3d' && (
        <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={showCdss} onChange={(e) => setShowCdss(e.target.checked)} /> CDSS markers
        </label>
      )}
    </div>
  );
}

function SliceSlider({ value, max, onChange }) {
  return (
    <input
      type="range"
      min={0}
      max={max}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{ width: '100%', marginTop: 10 }}
      aria-label="Slice"
    />
  );
}

// Three linked planes. Clicking any plane moves the crosshair (and the other planes).
function MprView({ common, cursor, setCursor, markersFor }) {
  const { volume } = common;
  const top = volume.nz - 1;
  const panels = [
    { plane: 'axial', index: cursor.z, cross: { x: cursor.x, y: cursor.y }, pick: (p) => ({ ...cursor, x: Math.round(p.x), y: Math.round(p.y) }) },
    { plane: 'coronal', index: cursor.y, cross: { x: cursor.x, y: top - cursor.z }, pick: (p) => ({ ...cursor, x: Math.round(p.x), z: Math.round(top - p.y) }) },
    { plane: 'sagittal', index: cursor.x, cross: { x: cursor.y, y: top - cursor.z }, pick: (p) => ({ ...cursor, y: Math.round(p.x), z: Math.round(top - p.y) }) },
  ];
  const clampCursor = (c) => ({
    x: Math.max(0, Math.min(volume.nx - 1, c.x)),
    y: Math.max(0, Math.min(volume.ny - 1, c.y)),
    z: Math.max(0, Math.min(volume.nz - 1, c.z)),
  });
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
      {panels.map((p) => (
        <div key={p.plane}>
          <Viewport
            {...common}
            plane={p.plane}
            index={p.index}
            onIndex={(i) => setCursor(clampCursor({ ...cursor, [p.plane === 'axial' ? 'z' : p.plane === 'coronal' ? 'y' : 'x']: i }))}
            tool="crosshair"
            crosshair={p.cross}
            onPick={(pt) => setCursor(clampCursor(p.pick(pt)))}
            markers={markersFor(p.plane, p.index)}
            height={320}
          />
          <SliceSlider
            value={p.index}
            max={planeSize(volume, p.plane) - 1}
            onChange={(i) => setCursor({ ...cursor, [p.plane === 'axial' ? 'z' : p.plane === 'coronal' ? 'y' : 'x']: i })}
          />
        </div>
      ))}
    </div>
  );
}

// CPU ray-cast volume rendering. Drag to rotate.
function VolumeView({ volume, wl }) {
  const small = useMemo(() => downsample(volume, 128), [volume]);
  const canvasRef = useRef(null);
  const [angles, setAngles] = useState({ azimuth: 20, elevation: 10 });
  const [mode, setMode] = useState('mip');
  const [dragging, setDragging] = useState(false);
  const drag = useRef(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const size = dragging ? 200 : 380;
      const image = renderVolume(small, { ...angles, mode, window: wl, size });
      const canvas = canvasRef.current;
      canvas.width = size;
      canvas.height = size;
      canvas.getContext('2d').putImageData(image, 0, 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [small, angles, mode, wl, dragging]);

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10, alignItems: 'center' }}>
        <div className="segmented">
          {Object.entries(RENDER_MODES).map(([key, m]) => (
            <button key={key} className={mode === key ? 'on' : ''} onClick={() => setMode(key)}>
              {m.label}
            </button>
          ))}
        </div>
        <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          Rotate
          <input type="range" min={-180} max={180} value={angles.azimuth} onChange={(e) => setAngles({ ...angles, azimuth: Number(e.target.value) })} />
        </label>
        <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          Tilt
          <input type="range" min={-80} max={80} value={angles.elevation} onChange={(e) => setAngles({ ...angles, elevation: Number(e.target.value) })} />
        </label>
      </div>
      <canvas
        ref={canvasRef}
        style={{ width: 'min(100%, 520px)', aspectRatio: '1', display: 'block', margin: '0 auto', borderRadius: 8, background: '#000', cursor: 'grab', touchAction: 'none' }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, angles };
          setDragging(true);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const d = drag.current;
          setAngles({
            azimuth: ((d.angles.azimuth + (e.clientX - d.x) * 0.6 + 540) % 360) - 180,
            elevation: Math.max(-80, Math.min(80, d.angles.elevation + (e.clientY - d.y) * 0.4)),
          });
        }}
        onPointerUp={() => {
          drag.current = null;
          setDragging(false);
        }}
        aria-label="3D volume rendering"
      />
      <p className="small" style={{ color: '#8b9bb0', textAlign: 'center', marginTop: 8 }}>
        Drag to rotate. MIP uses the current window; the other modes colour tissue by Hounsfield range.
      </p>
    </div>
  );
}

// Side-by-side comparison with another study of the same patient (e.g. baseline vs follow-up, CT vs MRI).
function CompareView({ api, study, common, cursor, setCursor, tool }) {
  const [others, setOthers] = useState(null);
  const [otherId, setOtherId] = useState('');
  const [sync, setSync] = useState(true);
  const [otherIndex, setOtherIndex] = useState(0);
  const patientId = study.item.order.patient.id;

  useEffect(() => {
    api
      .get(`/imaging/studies?patientId=${patientId}`)
      .then((list) => setOthers(list.filter((s) => s.id !== study.id && s.series.length && /^orthanc:\/\/studies\/[0-9a-f]{8}-/.test(s.imagePath ?? ''))))
      .catch(() => setOthers([]));
  }, [api, patientId, study.id]);

  const other = others?.find((s) => s.id === Number(otherId));
  const otherSeriesId = other ? [...other.series].sort((a, b) => (b.numInstances ?? 0) - (a.numInstances ?? 0))[0].id : null;
  const { volume: otherVolume, error, loading } = useVolume(api, otherSeriesId);
  const { volume } = common;

  const mapIndex = (z, from, to) => Math.round((z / Math.max(1, from.nz - 1)) * (to.nz - 1));
  useEffect(() => {
    if (otherVolume) setOtherIndex(mapIndex(cursor.z, volume, otherVolume));
  }, [otherVolume]); // eslint-disable-line react-hooks/exhaustive-deps

  const moveCurrent = (z) => {
    setCursor({ ...cursor, z });
    if (sync && otherVolume) setOtherIndex(mapIndex(z, volume, otherVolume));
  };
  const moveOther = (z) => {
    setOtherIndex(z);
    if (sync && otherVolume) setCursor({ ...cursor, z: mapIndex(z, otherVolume, volume) });
  };
  const viewTool = ['window', 'pan', 'zoom'].includes(tool) ? tool : 'window';

  if (others === null) return <div style={{ padding: 30 }}>Looking for other studies of this patient…</div>;
  if (!others.length) {
    return <div style={{ padding: 30, textAlign: 'center' }}>This patient has no other study in the PACS to compare with.</div>;
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }}>
        <select className="select" style={{ width: 'auto', background: '#161c25', color: '#dbe4ee' }} value={otherId} onChange={(e) => setOtherId(e.target.value)} aria-label="Study to compare">
          <option value="">Choose a study to compare…</option>
          {others.map((s) => (
            <option key={s.id} value={s.id}>
              {s.item.service.name} · {new Date(s.performedAt).toLocaleDateString()} (#{s.id})
            </option>
          ))}
        </select>
        <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} /> Link scrolling
        </label>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8 }}>
        <div>
          <div className="small" style={{ marginBottom: 4 }}>
            This study · {new Date(study.performedAt).toLocaleDateString()}
          </div>
          <Viewport {...common} index={cursor.z} onIndex={moveCurrent} tool={viewTool} height={400} label="Current" />
          <SliceSlider value={cursor.z} max={volume.nz - 1} onChange={moveCurrent} />
        </div>
        <div>
          <div className="small" style={{ marginBottom: 4 }}>
            {other ? `${other.item.service.name} · ${new Date(other.performedAt).toLocaleDateString()}` : 'Comparison'}
          </div>
          {!other && <div style={{ padding: 40, textAlign: 'center', border: '1px dashed #2b3442', borderRadius: 8 }}>Choose a study above.</div>}
          {loading && <div style={{ padding: 40, textAlign: 'center' }}>Loading…</div>}
          {error && <div style={{ padding: 40, color: '#ff9b9b' }}>{error}</div>}
          {otherVolume && (
            <>
              <Viewport {...common} volume={otherVolume} index={otherIndex} onIndex={moveOther} tool={viewTool} height={400} label="Comparison" />
              <SliceSlider value={otherIndex} max={otherVolume.nz - 1} onChange={moveOther} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
