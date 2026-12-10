import { useMemo } from 'react';

const PACS_VIEWER_URL = (import.meta.env.VITE_OHIF_URL || 'http://localhost:3001').replace(/\/$/, '');

export default function DicomViewer({ study, patient }) {
  const viewerUrl = useMemo(
    () => `${PACS_VIEWER_URL}/viewer?StudyInstanceUIDs=${encodeURIComponent(study.dicomStudyUid)}`,
    [study.dicomStudyUid],
  );

  return (
    <section className="card" aria-label="Real DICOM diagnostic viewer">
      <div className="card-head">
        <div>
          <h3>Diagnostic DICOM viewer</h3>
          <div className="small muted">
            {patient.fullName} · {study.series.length} series · {study.series.reduce((sum, s) => sum + (s.numInstances ?? 0), 0)} instances
          </div>
        </div>
        <a className="btn btn-ghost btn-sm" href={viewerUrl} target="_blank" rel="noreferrer">
          Open full viewer ↗
        </a>
      </div>
      <div className="card-body">
        <div
          style={{
            width: '100%',
            height: 'min(78vh, 900px)',
            minHeight: 620,
            overflow: 'hidden',
            borderRadius: 12,
            background: '#101318',
            border: '1px solid #252b34',
          }}
        >
          <iframe
            title={`OHIF DICOM viewer for ${patient.fullName}`}
            src={viewerUrl}
            style={{ width: '100%', height: '100%', border: 0, display: 'block' }}
            allow="fullscreen"
            allowFullScreen
          />
        </div>
        <p className="small muted" style={{ margin: '12px 0 0' }}>
          Images are loaded from the Orthanc PACS through DICOMweb. Use the viewer toolbar for window/level, zoom, pan,
          stack scrolling, rotation, inversion, measurements, annotations, cine and supported modality tools. MPR and
          3D tools require suitable multi-slice volumetric data.
        </p>
      </div>
    </section>
  );
}
