import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import CdssResultCard from '../components/CdssResultCard.jsx';
import MedilinkViewer from '@imaging/viewer/MedilinkViewer.jsx';
import ReportEditor from '../components/ReportEditor.jsx';
import Icon from '../components/ui/Icon.jsx';
import LoadState from '../components/ui/LoadState.jsx';
import Modal from '../components/ui/Modal.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import { useApi } from '../hooks/useApi.js';
import { useEntrance } from '../hooks/useMotion.js';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/AuthContext.jsx';
import { dateTime } from '../lib/format.js';
import { useToast } from '../lib/ToastContext.jsx';

export default function StudyPage() {
  const { id } = useParams();
  const { is, user } = useAuth();
  const toast = useToast();
  const { data: study, error, loading, reload } = useApi(`/imaging/studies/${id}`);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const navigate = useNavigate();
  const scope = useEntrance([Boolean(study)]);

  const run = async (fn, success) => {
    setBusy(true);
    try {
      await fn();
      if (success) toast.success(success);
      await reload();
    } catch (err) {
      toast.error('Something went wrong', err.message);
    } finally {
      setBusy(false);
    }
  };

  const removeStudy = async () => {
    setBusy(true);
    try {
      const removed = await api.del(`/imaging/studies/${study.id}`);
      toast.success('Study removed', `Images ${removed.pacs}. The order is open for a new upload.`);
      navigate('/worklist/imaging');
    } catch (err) {
      toast.error('Could not remove the study', err.message);
      setBusy(false);
      setConfirmRemove(false);
    }
  };

  const patient = study?.item.order.patient;
  const clinician = is('DOCTOR', 'RADIOLOGIST');

  return (
    <div ref={scope}>
      <LoadState loading={loading} error={error} onRetry={reload} rows={3}>
        {study && (
          <div className="stack">
            <div className="spread" data-animate style={{ flexWrap: 'wrap' }}>
              <div>
                <Link to={is('PATIENT') ? '/me' : `/patients/${patient.id}`} className="small strong">
                  ← {patient.fullName}
                </Link>
                <h1 style={{ fontSize: 24, fontWeight: 800, marginTop: 4 }}>{study.item.service.name}</h1>
                <div className="small muted">
                  Study #{study.id} · {dateTime(study.performedAt)} · ordered by {study.item.order.doctor.fullName} ·{' '}
                  <span className="mono" title={study.dicomStudyUid}>
                    UID {study.dicomStudyUid.slice(0, 22)}…
                  </span>
                </div>
              </div>
              <div className="row">
                <StatusBadge value={study.item.order.priority} dot={false} />
                <StatusBadge value={study.item.status} />
                {is('ADMIN') && study.report?.status !== 'FINAL' && (
                  <button className="btn btn-danger btn-sm" onClick={() => setConfirmRemove(true)} disabled={busy}>
                    <Icon name="x" size={14} /> Remove study
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-main" style={{ alignItems: 'start' }}>
              <div className="stack" data-animate>
                <MedilinkViewer
                  study={study}
                  patient={patient}
                  api={api}
                  user={user}
                  canAnnotate={is('RADIOLOGIST', 'DOCTOR') && study.report?.status !== 'FINAL'}
                  toast={toast}
                  onChanged={reload}
                />
                <div className="card">
                  <div className="card-head">
                    <h3>Study series</h3>
                    <span className="hint">{study.series.length} series from PACS</span>
                  </div>
                  <div className="card-body">
                    <div className="list">
                      {study.series.map((series) => (
                        <div key={series.id} className="list-item">
                          <span className="list-icon tone-imaging">
                            <Icon name="layers" size={15} />
                          </span>
                          <div style={{ flex: 1 }}>
                            <div className="small strong">{series.description || 'Untitled series'}</div>
                            <div className="small muted">
                              {series.modality || '—'} · {series.bodyPart || 'Body part not specified'} · {series.numInstances ?? 0} instance(s)
                            </div>
                            <div className="small muted mono">{series.seriesUid}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="stack">
                {!is('PATIENT') && (
                  <CdssResultCard
                    result={study.cdssResults[0]}
                    canReview={clinician}
                    canRerun={is('RADIOLOGIST') && study.report?.status !== 'FINAL'}
                    busy={busy}
                    onReview={(reviewStatus) =>
                      run(() => api.patch(`/cdss/results/${study.cdssResults[0].id}/review`, { reviewStatus }), reviewStatus === 'ACCEPTED' ? 'CDSS review accepted' : 'CDSS review rejected')
                    }
                    onRerun={() => run(() => api.post(`/imaging/studies/${study.id}/analyze`), 'Image analysis finished')}
                  />
                )}
                <ReportEditor
                  report={study.report}
                  study={study}
                  editable={is('RADIOLOGIST')}
                  busy={busy}
                  onSave={(body) => run(() => api.put(`/imaging/studies/${study.id}/report`, body), body.status === 'FINAL' ? 'Report signed and released' : 'Draft saved')}
                />
              </div>
            </div>
          </div>
        )}
      </LoadState>
      {confirmRemove && study && (
        <Modal
          title="Remove this study?"
          onClose={() => !busy && setConfirmRemove(false)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setConfirmRemove(false)} disabled={busy}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={removeStudy} disabled={busy}>
                {busy ? <span className="spinner" /> : 'Remove study'}
              </button>
            </>
          }
        >
          <p>
            <b>{study.item.service.name}</b> for <b>{patient.fullName}</b> (study #{study.id}) will be deleted from MediLink and its
            images from the PACS, together with its CDSS results, draft report and annotations.
          </p>
          <p className="small muted" style={{ marginTop: 10 }}>
            The order stays and returns to the imaging worklist, so the correct DICOM files can be uploaded. This cannot be undone.
          </p>
        </Modal>
      )}
    </div>
  );
}
