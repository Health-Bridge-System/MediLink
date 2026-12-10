import { useEffect, useRef, useState } from 'react';
import { loadSeries } from './dicom/loader.js';

// Loaded series are kept per PACS series id, so switching layouts, series or
// comparison panes never downloads the same images twice.
const cache = new Map();
const MAX_CACHED = 4;

export function useSeries(client, pacsSeries) {
  const [state, setState] = useState({ series: null, loading: false, error: null, progress: [0, 0] });
  const key = pacsSeries?.orthancId;
  const ids = useRef(null);
  ids.current = pacsSeries?.instances;

  useEffect(() => {
    if (!key) {
      setState({ series: null, loading: false, error: null, progress: [0, 0] });
      return undefined;
    }
    if (cache.has(key)) {
      setState({ series: cache.get(key), loading: false, error: null, progress: [1, 1] });
      return undefined;
    }
    const ctrl = new AbortController();
    setState({ series: null, loading: true, error: null, progress: [0, ids.current.length] });
    loadSeries(client, ids.current, {
      signal: ctrl.signal,
      onProgress: (done, total) => setState((s) => ({ ...s, progress: [done, total] })),
    }).then(
      (series) => {
        if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value);
        cache.set(key, series);
        setState({ series, loading: false, error: null, progress: [1, 1] });
      },
      (err) => {
        if (err.name !== 'AbortError') setState({ series: null, loading: false, error: err.message, progress: [0, 0] });
      },
    );
    return () => ctrl.abort();
  }, [client, key]);

  return state;
}

export function forgetSeries(orthancId) {
  cache.delete(orthancId);
}
