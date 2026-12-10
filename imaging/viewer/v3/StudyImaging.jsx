import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ComparePane from './ComparePane.jsx';
import PacsActions from './PacsActions.jsx';
import Viewport, { annotationLabel } from './render/Viewport.jsx';
import VolumeView from './render/VolumeView.jsx';
import { applyFilters } from './render/filters.js';
import { presetsFor } from './render/lut.js';
import { cursorFromPlane, cursorOnPlane, extractSlice, planeAxes, planeDepth, planes } from './render/mpr.js';
import { fmt } from './render/measure.js';
import { useSeries } from './useSeries.js';
import './viewer3.css';

// Phase 3 DICOM viewer: real DICOM from the PACS, MPR, 3D volume rendering,
// enhancement filters, measurements / notes saved to the patient record,
// CDSS findings on the images and side-by-side comparison.
//
// When the PACS has no images for the study, `fallback` (the Phase 2 viewer)
// is shown, with buttons to upload DICOM files or generate test images.

const PLANE_COLORS = { k: '#5ab0ff', j: '#ffd25a', i: '#7be38f' };
const FRESH_VIEW = { zoom: 1, panX: 0, panY: 0, rotation: 0, flipH: false };
const TOOLS = [
  ['crosshair', 'Crosshair', 'Click to move the MPR cursor'],
  ['pan', 'Pan', 'Drag to move (middle button too)'],
  ['zoom', 'Zoom', 'Drag up/down (Ctrl + wheel too)'],
  ['wl', 'W/L', 'Drag to change window/level (right button too)'],
  ['length', 'Length', 'Drag to measure a distance'],
  ['angle', 'Angle', 'Drag one arm, then click the third point'],
  ['roi', 'ROI', 'Drag an ellipse: area, mean ± SD'],
  ['text', 'Note', 'Type a note, then click on the image'],
];
// Viewer state survives the study page reloading after a save (it remounts the viewer).
const memory = new Map();
function usePersistedState(scope, name, initial) {
  const key = `${scope}:${name}`;
  const [value, setValue] = useState(() => (memory.has(key) ? memory.get(key) : initial));
  useEffect(() => {
    memory.set(key, value);
  }, [key, value]);
  return [value, setValue];
}

const date = (v) => (v ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(v)) : '—');

export default function StudyImaging({ study, series: selected, patient, client, canAnnotate, canManage, showCdss, onChanged, notify, fallback }) {
  const [listing, setListing] = useState(() => ({ loading: true, data: memory.get(`listing:${study.id}`) ?? null, error: null }));
  const reloadListing = useCallback(() => {
    setListing((l) => ({ ...l, loading: true }));
    client.get(`/dicom/studies/${study.id}`).then(
      (data) => {
        memory.set(`listing:${study.id}`, data);
        setListing({ loading: false, data, error: null });
      },
      (err) => setListing({ loading: false, data: null, error: err.message }),
    );
  }, [client, study.id]);
  useEffect(reloadListing, [reloadListing]);

  const pacsSeries = listing.data?.series.find((s) => s.seriesUid === selected?.seriesUid) ?? listing.data?.series[0];
  const { series: vol, error, progress } = useSeries(client, pacsSeries);
  const refresh = () => {
    reloadListing();
    onChanged?.();
  };

  if (!listing.data?.available) {
    return (
      <div className="stack">
        {fallback}
        <div className="v3-notice">
          <div>
            <strong>{listing.loading ? 'Checking the PACS…' : 'No DICOM images in the PACS for this study yet.'}</strong>
            <div className="small">
              {listing.error ??
                (listing.data?.pacs === 'down'
                  ? 'Orthanc is not running. Start it with: docker compose -f docker-compose.yml -f docker-compose.imaging.yml up -d'
                  : 'The viewer above shows generated preview images. Store real DICOM images to unlock MPR, 3D, filters and CDSS on pixels.')}
            </div>
          </div>
          {canManage && listing.data?.pacs === 'up' && <PacsActions study={study} client={client} notify={notify} onDone={refresh} />}
        </div>
      </div>
    );
  }

  if (!vol) {
    return (
      <div className="v3 v3-loading">
        {error ? (
          <span>Could not load the series: {error}</span>
        ) : (
          <>
            <span>
              Loading {pacsSeries?.description || 'series'} · {progress[0]} / {progress[1]} images
            </span>
            <div className="v3-progress">
              <div style={{ width: `${(100 * progress[0]) / Math.max(1, progress[1])}%` }} />
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <LoadedViewer
      key={pacsSeries.orthancId}
      study={study}
      vol={vol}
      pacsSeries={pacsSeries}
      savedAnnotations={study.series.find((s) => s.seriesUid === vol.seriesUid)?.annotations ?? []}
      patient={patient}
      client={client}
      canAnnotate={canAnnotate}
      canManage={canManage}
      showCdss={showCdss}
      notify={notify}
      onChanged={onChanged}
      refresh={refresh}
    />
  );
}

function LoadedViewer({ study, vol, pacsSeries, savedAnnotations, patient, client, canAnnotate, canManage, showCdss, notify, onChanged, refresh }) {
  const isVolume = vol.kind === 'volume';
  const planeList = useMemo(() => planes(vol), [vol]);
  const presets = useMemo(() => presetsFor(vol), [vol]);
  const keep = (name, initial) => usePersistedState(`${study.id}:${pacsSeries.orthancId}`, name, initial);
  const [layout, setLayout] = keep('layout', isVolume ? 'mpr' : 'stack');
  const [tool, setTool] = keep('tool', isVolume ? 'crosshair' : 'pan');
  const [wl, setWl] = keep('wl', vol.defaultWindow);
  const [invert, setInvert] = keep('invert', false);
  const [filters, setFilters] = keep('filters', { denoise: false, smooth: 0, sharpen: 0 });
  const [cursor, setCursor] = keep('cursor', { i: Math.floor(vol.width / 2), j: Math.floor(vol.height / 2), k: Math.floor(vol.depth / 2) });
  const [views, setViews] = keep('views', { k: FRESH_VIEW, j: FRESH_VIEW, i: FRESH_VIEW });
  const [activePlane, setActivePlane] = keep('active', 'k');
  const [pending, setPending] = keep('pending', []);
  const [noteText, setNoteText] = useState('');
  const [saving, setSaving] = useState(false);
  const [full, setFull] = keep('full', false);
  const [sync, setSync] = keep('sync', true);
  const [analysis, setAnalysis] = useState(null);
  const [showFindings, setShowFindings] = keep('findings', true);
  const [heatmap, setHeatmap] = useState(null);
  const [showHeatmap, setShowHeatmap] = keep('heatmap', false);
  const canvases = { k: useRef(null), j: useRef(null), i: useRef(null), vr: useRef(null) };
  const monochrome1 = vol.photometric === 'MONOCHROME1';
  const unit = vol.modality === 'CT' ? 'HU' : '';

  // CDSS output for this study (staff only)
  const cdssResult = study.cdssResults?.[0];
  useEffect(() => {
    if (!showCdss) return;
    client.get(`/dicom/studies/${study.id}/analysis`).then(setAnalysis, () => setAnalysis(null));
  }, [client, showCdss, study.id, cdssResult?.id]);

  useEffect(() => {
    const path = cdssResult?.heatmapPath;
    if (!showCdss || !path?.startsWith('/api/')) return undefined;
    let url;
    const img = new Image();
    client.imageUrl(path.slice(4)).then((u) => {
      url = u;
      img.onload = () => setHeatmap(img);
      img.src = u;
    }, () => setHeatmap(null));
    return () => url && URL.revokeObjectURL(url);
  }, [client, showCdss, cdssResult?.heatmapPath]);

  const findings = useMemo(() => {
    if (!analysis || analysis.series_uid !== vol.seriesUid) return [];
    return (analysis.findings ?? [])
      .filter((f) => f.row != null && f.col != null)
      .map((f) => {
        const k = f.sop_uid ? vol.sopUids.indexOf(f.sop_uid) : -1;
        return { ...f, at: { i: f.col, j: f.row, k: k >= 0 ? k : f.slice_index ?? 0 } };
      });
  }, [analysis, vol]);

  // --- slices for each plane (cached, so objects stay stable between renders) ---
  const sliceCache = useRef(new Map());
  const cached = (key, make) => {
    const store = sliceCache.current;
    if (!store.has(key)) {
      if (store.size > 48) store.delete(store.keys().next().value);
      store.set(key, make());
    }
    return store.get(key);
  };
  const filterKey = `${filters.denoise}|${filters.smooth}|${filters.sharpen}`;
  const raws = {};
  const images = {};
  for (const p of planeList) {
    raws[p.id] = cached(`raw:${p.id}:${cursor[p.id]}`, () => extractSlice(vol, p.id, cursor[p.id]));
    images[p.id] = cached(`img:${p.id}:${cursor[p.id]}:${filterKey}`, () => applyFilters(raws[p.id], filters));
  }

  const moveSlice = (plane, d) => setCursor((c) => ({ ...c, [plane]: Math.min(planeDepth(vol, plane) - 1, Math.max(0, c[plane] + d)) }));
  const sopAt = (k) => vol.sopUids[k];

  const annotationsFor = (plane) => {
    const index = cursor[plane];
    const out = pending.filter((a) => a.plane === plane && a.index === index);
    if (plane === 'k') {
      const sop = sopAt(index);
      for (const a of savedAnnotations) {
        if (a.instanceUid && a.instanceUid === sop) out.push({ type: a.type, points: a.geometry.points, value: a.geometry.value, unit: a.geometry.unit, note: a.note, saved: true });
      }
    }
    return out;
  };

  const markersFor = (plane) => {
    if (!showFindings) return [];
    const thickness = { k: vol.spacing[2], j: vol.spacing[1], i: vol.spacing[0] }[plane];
    return findings
      .filter((f) => Math.abs(cursor[plane] - f.at[plane]) <= Math.max(1, ((f.radius_px ?? 6) * vol.spacing[0]) / thickness))
      .map((f) => ({ ...cursorOnPlane(vol, plane, { i: Math.round(f.at.i), j: Math.round(f.at.j), k: f.at.k }), r: f.radius_px ?? 8, label: f.size_mm ? `${f.label} ${f.size_mm} mm` : f.label }));
  };

  const addAnnotation = (plane) => (a) => setPending((list) => [...list, { ...a, plane, index: cursor[plane], id: crypto.randomUUID?.() ?? String(Math.random()) }]);

  const savable = pending.filter((a) => a.plane === 'k');
  const saveAnnotations = async () => {
    if (!pacsSeries.medilinkSeriesId) {
      notify?.error('Cannot save', 'This series is not linked to the record yet. Use "Re-sync PACS".');
      return;
    }
    setSaving(true);
    try {
      for (const a of savable) {
        await client.post(`/imaging/series/${pacsSeries.medilinkSeriesId}/annotations`, {
          instanceUid: sopAt(a.index),
          type: a.type,
          geometry: { points: a.points.map((p) => ({ x: p.x, y: p.y })), ...(a.value !== undefined && { value: a.value }), ...(a.unit && { unit: a.unit }) },
          ...(a.note && { note: a.note.slice(0, 1000) }),
        });
      }
      setPending((list) => list.filter((a) => a.plane !== 'k'));
      notify?.success(`${savable.length} annotation(s) saved to the patient record`);
      onChanged?.();
    } catch (err) {
      notify?.error('Could not save annotations', err.message);
    } finally {
      setSaving(false);
    }
  };

  const activeCanvas = () => (layout === '3d' ? canvases.vr.current : canvases[activePlane]?.current ?? canvases.k.current);
  const exportPng = () => {
    const c = activeCanvas();
    if (!c) return;
    const a = document.createElement('a');
    a.download = `medilink-study${study.id}-${layout === '3d' ? '3d' : `${activePlane}${cursor[activePlane] + 1}`}.png`;
    a.href = c.toDataURL('image/png');
    a.click();
  };
  const keyImage = async () => {
    if (!pacsSeries.medilinkSeriesId) return;
    const k = cursor.k;
    try {
      await client.post(`/imaging/series/${pacsSeries.medilinkSeriesId}/annotations`, {
        instanceUid: sopAt(k),
        type: 'TEXT',
        geometry: { points: [{ x: 8, y: 16 }] },
        note: `Key image${noteText.trim() ? `: ${noteText.trim()}` : ''} (W ${Math.round(wl.width)} / L ${Math.round(wl.level)})`,
      });
      notify?.success(`Image ${k + 1} marked as key image in the record`);
      onChanged?.();
    } catch (err) {
      notify?.error('Could not mark key image', err.message);
    }
  };

  const viewFor = (plane) => views[plane];
  const setViewFor = (plane) => (v) => setViews((all) => ({ ...all, [plane]: v }));
  const activeView = views[activePlane] ?? views.k;
  const patchActiveView = (patch) => setViews((all) => ({ ...all, [activePlane]: { ...all[activePlane], ...patch } }));
  const resetAll = () => {
    setViews({ k: FRESH_VIEW, j: FRESH_VIEW, i: FRESH_VIEW });
    setWl(vol.defaultWindow);
    setInvert(false);
    setFilters({ denoise: false, smooth: 0, sharpen: 0 });
  };

  const port = (p) => {
    const plane = p.id;
    const index = cursor[plane];
    const depth = planeDepth(vol, plane);
    const showHeat = showHeatmap && heatmap && plane === 'k' && vol.depth === 1;
    return (
      <Viewport
        key={plane}
        canvasRef={canvases[plane]}
        image={images[plane]}
        raw={raws[plane]}
        wl={wl}
        invert={invert !== monochrome1}
        view={viewFor(plane)}
        onView={setViewFor(plane)}
        tool={tool === 'crosshair' && !isVolume ? 'pan' : tool}
        cursor={layout === 'mpr' ? cursorOnPlane(vol, plane, cursor) : null}
        crossColors={{ v: PLANE_COLORS[plane === 'k' ? 'i' : plane === 'j' ? 'i' : 'j'], h: PLANE_COLORS[plane === 'k' ? 'j' : 'k'] }}
        annotations={annotationsFor(plane)}
        markers={markersFor(plane)}
        overlay={showHeat ? heatmap : null}
        onSlice={(d) => moveSlice(plane, d)}
        onCursor={(x, y) => setCursor((c) => cursorFromPlane(vol, plane, c, x, y))}
        onAnnotate={addAnnotation(plane)}
        onWl={setWl}
        noteText={noteText}
        axes={planeAxes(vol, plane)}
        unit={unit}
        active={activePlane === plane}
        onActivate={() => setActivePlane(plane)}
        accent={PLANE_COLORS[plane]}
        corners={{
          tl: (
            <>
              {patient.fullName}
              <br />
              ML-{String(patient.id).padStart(5, '0')} · {date(study.performedAt)}
            </>
          ),
          tr: (
            <>
              {vol.modality} · {p.label}
              <br />
              {plane === 'k' ? vol.description : 'Reformat'}
              <br />
              {depth > 1 ? `Img ${index + 1}/${depth}` : ''}
            </>
          ),
          bl: (
            <>
              W {Math.round(wl.width)} · L {Math.round(wl.level)}
              {invert !== monochrome1 && ' · INV'}
              <br />
              {viewFor(plane).zoom.toFixed(2)}× · {viewFor(plane).rotation}°{viewFor(plane).flipH ? ' · flip' : ''}
              {(filters.denoise || filters.smooth || filters.sharpen) ? ' · filtered' : ''}
            </>
          ),
        }}
      />
    );
  };

  const layouts = [
    ['stack', '2D'],
    ...(isVolume ? [['mpr', 'MPR'], ['3d', '3D']] : []),
    ['compare', 'Compare'],
  ];

  return (
    <div className={`v3${full ? ' v3-full' : ''}`}>
      <div className="v3-bar">
        <div className="v3-seg">
          {layouts.map(([id, label]) => (
            <button key={id} className={layout === id ? 'on' : ''} onClick={() => setLayout(id)}>
              {label}
            </button>
          ))}
        </div>
        {layout !== '3d' && (
          <div className="v3-seg">
            {TOOLS.filter(([id]) => (id === 'crosshair' ? isVolume && layout === 'mpr' : true)).map(([id, label, hint]) => (
              <button
                key={id}
                className={tool === id ? 'on' : ''}
                title={hint}
                onClick={() => setTool(id)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <span className="v3-info">
          {vol.width}×{vol.height}×{vol.depth} · {fmt(vol.spacing[0], 2)}×{fmt(vol.spacing[1], 2)}×{fmt(vol.spacing[2], 2)} mm{vol.skipped ? ` · ${vol.skipped} unreadable` : ''}
        </span>
        <button className="v3-icon" onClick={() => setFull((f) => !f)} title={full ? 'Exit full screen' : 'Full screen'}>
          {full ? '⤡' : '⤢'}
        </button>
      </div>

      <div className="v3-body">
        <div className={`v3-stage layout-${layout}`}>
          {layout === 'stack' && port(planeList[0])}
          {layout === 'mpr' && (
            <>
              {planeList.map(port)}
              <VolumeView series={vol} canvasRef={canvases.vr} />
            </>
          )}
          {layout === '3d' && <VolumeView series={vol} canvasRef={canvases.vr} active />}
          {layout === 'compare' && (
            <>
              {port(planeList[0])}
              <ComparePane
                client={client}
                patientId={patient.id}
                currentStudyId={study.id}
                leftSeries={vol}
                leftFraction={vol.depth > 1 ? cursor.k / (vol.depth - 1) : 0}
                sync={sync}
                view={views.k}
                onView={setViewFor('k')}
                wl={wl}
                onWl={setWl}
                invert={invert}
                filters={filters}
                tool={tool}
              />
            </>
          )}
        </div>

        <aside className="v3-side">
          {layout === 'compare' && (
            <section>
              <h4>Comparison</h4>
              <label className="v3-check">
                <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} /> Link slice, zoom/pan and window
              </label>
            </section>
          )}

          {layout !== '3d' && (
            <>
              <section>
                <h4>Window / level</h4>
                <div className="v3-chips">
                  {presets.map((p) => (
                    <button key={p.name} className={`tool-btn${Math.round(wl.width) === Math.round(p.width) && Math.round(wl.level) === Math.round(p.level) ? ' on' : ''}`} onClick={() => setWl({ width: p.width, level: p.level })}>
                      {p.name}
                    </button>
                  ))}
                </div>
                <Slider label="Width" value={wl.width} min={1} max={Math.max(2, vol.max - vol.min)} onChange={(width) => setWl({ ...wl, width })} />
                <Slider label="Level" value={wl.level} min={vol.min} max={vol.max} onChange={(level) => setWl({ ...wl, level })} />
              </section>

              <section>
                <h4>Enhancement</h4>
                <label className="v3-check">
                  <input type="checkbox" checked={filters.denoise} onChange={(e) => setFilters({ ...filters, denoise: e.target.checked })} /> Noise reduction (median)
                </label>
                <Slider label="Smoothing" value={filters.smooth} min={0} max={3} step={1} onChange={(smooth) => setFilters({ ...filters, smooth })} />
                <Slider label="Sharpening" value={filters.sharpen} min={0} max={3} step={1} onChange={(sharpen) => setFilters({ ...filters, sharpen })} />
                <label className="v3-check">
                  <input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} /> Invert
                </label>
              </section>

              <section>
                <h4>View{layout === 'mpr' ? ` · ${planeList.find((p) => p.id === activePlane)?.label}` : ''}</h4>
                <div className="v3-chips">
                  <button className="tool-btn" onClick={() => patchActiveView({ zoom: Math.min(12, activeView.zoom * 1.25) })}>Zoom +</button>
                  <button className="tool-btn" onClick={() => patchActiveView({ zoom: Math.max(0.25, activeView.zoom / 1.25) })}>Zoom −</button>
                  <button className="tool-btn" onClick={() => patchActiveView({ rotation: (activeView.rotation + 90) % 360 })}>Rotate 90°</button>
                  <button className="tool-btn" onClick={() => patchActiveView({ flipH: !activeView.flipH })}>Flip</button>
                  <button className="tool-btn" onClick={() => patchActiveView({ zoom: 1, panX: 0, panY: 0 })}>Fit</button>
                  <button className="tool-btn" onClick={resetAll}>Reset all</button>
                </div>
                <Slider label="Rotation" value={activeView.rotation} min={0} max={359} step={1} onChange={(rotation) => patchActiveView({ rotation })} />
                {planeDepth(vol, activePlane) > 1 && (
                  <Slider label={`Slice (${cursor[activePlane] + 1}/${planeDepth(vol, activePlane)})`} value={cursor[activePlane]} min={0} max={planeDepth(vol, activePlane) - 1} step={1} onChange={(v) => setCursor((c) => ({ ...c, [activePlane]: v }))} />
                )}
              </section>

              <section>
                <h4>Annotations</h4>
                {tool === 'text' && <input className="v3-input" placeholder="Note text, then click the image" value={noteText} maxLength={300} onChange={(e) => setNoteText(e.target.value)} />}
                {pending.length === 0 && <div className="small v3-muted">Measure with Length, Angle or ROI. Notes need the Note tool.</div>}
                <ul className="v3-list">
                  {pending.map((a) => (
                    <li key={a.id}>
                      <span>
                        {a.type} · {annotationLabel(a)}
                        <small>
                          {' '}
                          {planeList.find((p) => p.id === a.plane)?.label} {a.index + 1}
                        </small>
                      </span>
                      <button onClick={() => setPending((l) => l.filter((x) => x.id !== a.id))} title="Discard">
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
                {canAnnotate && (
                  <div className="v3-chips">
                    <button className="tool-btn" disabled={!savable.length || saving} onClick={saveAnnotations} title="Annotations on acquired slices are saved; reformat measurements stay local">
                      {saving ? 'Saving…' : `Save ${savable.length || ''} to record`}
                    </button>
                    <button className="tool-btn" onClick={keyImage} title="Mark this acquired slice as a key image in the record">
                      Key image
                    </button>
                  </div>
                )}
                <div className="v3-chips">
                  <button className="tool-btn" onClick={exportPng}>
                    Export PNG
                  </button>
                </div>
              </section>
            </>
          )}

          {showCdss && (
            <section>
              <h4>CDSS on images</h4>
              {!analysis && !cdssResult && <div className="small v3-muted">No analysis yet.</div>}
              {cdssResult && (
                <div className="small">
                  <strong>{cdssResult.prediction}</strong> · {Math.round(Number(cdssResult.confidence ?? 0) * 100)}%
                  <div className="v3-muted">{cdssResult.modelName}</div>
                </div>
              )}
              {analysis && analysis.series_uid !== vol.seriesUid && <div className="small v3-muted">Computed on another series of this study.</div>}
              {analysis?.measurements && Object.keys(analysis.measurements).length > 0 && (
                <dl className="v3-dl">
                  {Object.entries(analysis.measurements).map(([k, v]) => (
                    <div key={k}>
                      <dt>{k.replaceAll('_', ' ')}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {findings.length > 0 && (
                <ul className="v3-list">
                  {findings.map((f, n) => (
                    <li key={n}>
                      <button className="v3-link" onClick={() => setCursor({ i: Math.round(f.at.i), j: Math.round(f.at.j), k: f.at.k })}>
                        {f.label}
                        {f.size_mm ? ` ${f.size_mm} mm` : ''} · img {f.at.k + 1}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {analysis?.guidance?.map((g) => (
                <p key={g} className="small v3-guidance">
                  {g}
                </p>
              ))}
              <label className="v3-check">
                <input type="checkbox" checked={showFindings} onChange={(e) => setShowFindings(e.target.checked)} /> Show findings on images
              </label>
              {heatmap && (
                <label className="v3-check">
                  <input type="checkbox" checked={showHeatmap} onChange={(e) => setShowHeatmap(e.target.checked)} /> Heat map overlay
                </label>
              )}
              {analysis?.disclaimer && <p className="small v3-muted">{analysis.disclaimer}</p>}
            </section>
          )}

          {canManage && (
            <section>
              <h4>PACS</h4>
              <PacsActions study={study} client={client} notify={notify} onDone={refresh} compact hasImages />
              <button
                className="tool-btn"
                onClick={() =>
                  client.post(`/dicom/studies/${study.id}/sync`).then(
                    () => {
                      notify?.success('Series re-synced and CDSS re-run');
                      refresh();
                    },
                    (e) => notify?.error('Re-sync failed', e.message),
                  )
                }
              >
                Re-sync PACS
              </button>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange }) {
  return (
    <label className="v3-slider">
      <span>
        {label} <b>{Number.isInteger(step) ? Math.round(value) : fmt(value, Math.abs(max - min) > 20 ? 0 : 2)}</b>
      </span>
      <input type="range" min={min} max={max} step={step ?? (max - min) / 500} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
