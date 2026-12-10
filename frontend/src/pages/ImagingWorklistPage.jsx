import { useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import Icon from '../components/ui/Icon.jsx';
import LoadState from '../components/ui/LoadState.jsx';
import PageHead from '../components/ui/PageHead.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import { useApi } from '../hooks/useApi.js';
import { useEntrance } from '../hooks/useMotion.js';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/AuthContext.jsx';
import { age, relative } from '../lib/format.js';
import { useToast } from '../lib/ToastContext.jsx';

export default function ImagingWorklistPage() {
  const { is } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { refreshCounts } = useOutletContext();
  const [status, setStatus] = useState('OPEN');
  const { data, error, loading, reload } = useApi(`/orders/worklist?type=RADIOLOGY&status=${status}`);
  const pacs = useApi('/imaging/pacs/status');
  const [busy, setBusy] = useState(null);
  const [selectedItem, setSelectedItem] = useState(null);
  const fileInput = useRef(null);
  const scope = useEntrance([data?.length, status]);

  const chooseFiles = (item) => {
    setSelectedItem(item);
    if (fileInput.current) fileInput.current.click();
  };

  const uploadStudy = async (event) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    const item = selectedItem;
    if (!item || !files.length) return;

    setBusy(item.id);
    try {
      let expectedStudyUid = null;
      let orthancStudyId = null;

      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const uploaded = await api.uploadDicom(
          `/imaging/orders/${item.id}/instances`,
          file,
          expectedStudyUid,
        );
        if (!expectedStudyUid) {
          expectedStudyUid = uploaded.dicomStudyUid;
          orthancStudyId = uploaded.orthancStudyId;
        }
      }

      const study = await api.post(`/imaging/orders/${item.id}/finalize`, { orthancStudyId });
      toast.success('DICOM study stored in PACS', `${files.length} instance(s) uploaded · ${study.series.length} series registered`);
      refreshCounts();
      await reload();
      navigate(`/imaging/${study.id}`);
    } catch (err) {
      toast.error('DICOM upload failed', err.message);
      await reload();
    } finally {
      setBusy(null);
      setSelectedItem(null);
    }
  };

  return (
    <div ref={scope}>
      <PageHead
        title="Imaging worklist"
        subtitle="Upload the real DICOM files from one study. MediLink stores them in Orthanc PACS, reads the actual study and series metadata, then runs technical CDSS checks."
        actions={
          <div className="row">
            <span className={`badge ${pacs.data?.connected ? 'tone-lab' : 'tone-danger'}`}>
              <span className="badge-dot" />
              {pacs.loading ? 'Checking PACS…' : pacs.data?.connected ? 'PACS connected' : 'PACS offline'}
            </span>
            <div className="segmented">
              {[
                ['OPEN', 'Open'],
                ['COMPLETED', 'Reported'],
              ].map(([v, l]) => (
                <button key={v} className={status === v ? 'on' : ''} onClick={() => setStatus(v)}>
                  {l}
                </button>
              ))}
            </div>
          </div>
        }
      />

      <input
        ref={fileInput}
        type="file"
        accept=".dcm,application/dicom,application/octet-stream"
        multiple
        onChange={uploadStudy}
        style={{ display: 'none' }}
      />

      <div className="callout small" style={{ marginBottom: 16 }}>
        Select all instances belonging to one DICOM study. Do not upload a ZIP file or mix files from different studies.
        For a CT/MR stack, select every slice in the series (and any additional series from that same study).
      </div>

      <div className="card" data-animate>
        <LoadState loading={loading} error={error} onRetry={reload}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Exam</th>
                  <th>Patient</th>
                  <th>Priority</th>
                  <th>CDSS quality review</th>
                  <th>Report</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data?.map((item) => {
                  const study = item.imagingStudy;
                  const qc = study?.cdssResults?.[0];
                  return (
                    <tr key={item.id} data-animate>
                      <td>
                        <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
                          <span className="list-icon tone-imaging">
                            <Icon name="scan" size={16} />
                          </span>
                          <div>
                            <div className="cell-title">{item.service.name}</div>
                            <div className="cell-sub">
                              {item.service.modality} · order #{item.orderId} · {relative(item.createdAt)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <Link to={`/patients/${item.order.patient.id}`} className="cell-title">
                          {item.order.patient.fullName}
                        </Link>
                        <div className="cell-sub">
                          {age(item.order.patient.birthDate)} y · {item.order.doctor.fullName}
                        </div>
                      </td>
                      <td>
                        <StatusBadge value={item.order.priority} dot={false} />
                      </td>
                      <td>
                        {qc ? (
                          <div>
                            <div className="small strong">{qc.prediction}</div>
                            <StatusBadge value={qc.reviewStatus} />
                          </div>
                        ) : (
                          <span className="small muted">{study ? 'Quality checks pending' : 'After DICOM upload'}</span>
                        )}
                      </td>
                      <td>{study?.report ? <StatusBadge value={study.report.status} /> : <span className="small muted">{study ? 'Not started' : '—'}</span>}</td>
                      <td style={{ textAlign: 'right' }}>
                        {study ? (
                          <Link className="btn btn-primary btn-sm" to={`/imaging/${study.id}`}>
                            Open study
                          </Link>
                        ) : (
                          is('RADIOLOGIST') && (
                            <button className="btn btn-primary btn-sm" onClick={() => chooseFiles(item)} disabled={busy === item.id || !pacs.data?.connected}>
                              {busy === item.id ? <span className="spinner" /> : <Icon name="upload" size={14} />}
                              Upload DICOM
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {data && !data.length && <div className="empty">No imaging exams waiting.</div>}
          </div>
        </LoadState>
      </div>
    </div>
  );
}
