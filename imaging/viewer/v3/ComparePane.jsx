import { useEffect, useMemo, useState } from 'react';
import Viewport from './render/Viewport.jsx';
import { applyFilters } from './render/filters.js';
import { extractSlice, planeAxes } from './render/mpr.js';
import { useSeries } from './useSeries.js';

const shortDate = (v) => (v ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(v)) : '—');

// The right-hand side of comparison mode: any series from any of the patient's
// studies (earlier exams, another modality), optionally synchronised with the
// left viewport by relative slice position, zoom / pan and window.
export default function ComparePane({ client, patientId, currentStudyId, leftSeries, leftFraction, sync, view, onView, wl, onWl, invert, filters, tool }) {
  const [studies, setStudies] = useState(null);
  const [choice, setChoice] = useState(null); // { studyId, seriesUid }
  const [listing, setListing] = useState(null);
  const [error, setError] = useState(null);
  const [slice, setSlice] = useState(0);
  const [ownView, setOwnView] = useState({ zoom: 1, panX: 0, panY: 0, rotation: 0, flipH: false });
  const [ownWl, setOwnWl] = useState(null);

  useEffect(() => {
    client.get(`/dicom/patients/${patientId}/studies`).then(setStudies, (e) => setError(e.message));
  }, [client, patientId]);

  // Default: the most recent other study, else another series of this one.
  useEffect(() => {
    if (!studies || choice) return;
    const other = studies.find((s) => s.id !== currentStudyId && s.series.length);
    const same = studies.find((s) => s.id === currentStudyId);
    const pick = other ? { studyId: other.id, seriesUid: other.series[0].seriesUid } : same?.series.find((s) => s.seriesUid !== leftSeries.seriesUid) && { studyId: same.id, seriesUid: same.series.find((s) => s.seriesUid !== leftSeries.seriesUid).seriesUid };
    if (pick) setChoice(pick);
  }, [studies, choice, currentStudyId, leftSeries]);

  useEffect(() => {
    if (!choice) return;
    setListing(null);
    setError(null);
    client.get(`/dicom/studies/${choice.studyId}`).then(setListing, (e) => setError(e.message));
  }, [client, choice?.studyId]); // eslint-disable-line react-hooks/exhaustive-deps

  const pacsSeries = listing?.series.find((s) => s.seriesUid === choice?.seriesUid) ?? listing?.series[0];
  const { series, loading, error: loadError, progress } = useSeries(client, pacsSeries);

  useEffect(() => {
    if (series) setOwnWl(series.defaultWindow);
  }, [series]);

  const k = series ? (sync ? Math.round(leftFraction * (series.depth - 1)) : Math.min(slice, series.depth - 1)) : 0;
  const raw = useMemo(() => (series ? extractSlice(series, 'k', k) : null), [series, k]);
  const image = useMemo(() => (raw ? applyFilters(raw, filters) : null), [raw, filters]);
  const sameModality = series && series.modality === leftSeries.modality;
  const useWl = sync && sameModality ? wl : ownWl ?? series?.defaultWindow;
  const study = studies?.find((s) => s.id === choice?.studyId);

  return (
    <div className="v3-compare">
      <select
        className="v3-select"
        value={choice ? `${choice.studyId}|${choice.seriesUid}` : ''}
        onChange={(e) => {
          const [studyId, seriesUid] = e.target.value.split('|');
          setChoice({ studyId: Number(studyId), seriesUid });
          setSlice(0);
        }}
      >
        <option value="" disabled>
          Choose a series to compare…
        </option>
        {studies?.map((s) => (
          <optgroup key={s.id} label={`${shortDate(s.performedAt)} · ${s.service}${s.id === currentStudyId ? ' (this study)' : ''}`}>
            {s.series.map((se) => (
              <option key={se.seriesUid} value={`${s.id}|${se.seriesUid}`}>
                {se.modality} · {se.description ?? se.bodyPart ?? 'Series'}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {image ? (
        <Viewport
          image={image}
          raw={raw}
          wl={useWl}
          invert={invert !== (series.photometric === 'MONOCHROME1')}
          view={sync ? view : ownView}
          onView={sync ? onView : setOwnView}
          tool={['wl', 'pan', 'zoom'].includes(tool) ? tool : 'pan'}
          onSlice={(d) => !sync && setSlice((s) => Math.min(series.depth - 1, Math.max(0, s + d)))}
          onWl={sync && sameModality ? onWl : setOwnWl}
          axes={planeAxes(series, 'k')}
          unit={series.modality === 'CT' ? 'HU' : ''}
          accent="#7fd1c7"
          corners={{
            tl: (
              <>
                {study ? shortDate(study.performedAt) : ''}
                <br />
                {study?.service}
              </>
            ),
            tr: (
              <>
                {series.modality} · {series.description}
                <br />
                Img {k + 1}/{series.depth}
              </>
            ),
            bl: `W ${Math.round(useWl.width)} · L ${Math.round(useWl.level)}`,
          }}
        />
      ) : (
        <div className="v3-placeholder">
          {error || loadError
            ? error || loadError
            : loading
              ? `Loading ${progress[0]} / ${progress[1]}…`
              : listing && !listing.available
                ? 'That study has no images in the PACS.'
                : studies && !choice
                  ? 'No other series to compare for this patient.'
                  : 'Loading…'}
        </div>
      )}
    </div>
  );
}
