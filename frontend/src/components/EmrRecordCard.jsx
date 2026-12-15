import { useState } from 'react';
import Hl7Raw from './Hl7Raw.jsx';
import Icon from './ui/Icon.jsx';
import { api } from '../lib/api.js';

const FLAG_TONE = { H: 'var(--warn)', L: 'var(--warn)', HH: 'var(--danger)', LL: 'var(--danger)', AA: 'var(--danger)' };

const hl7Date = (ts) => (ts && ts.length >= 8 ? `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}${ts.length >= 12 ? ` ${ts.slice(8, 10)}:${ts.slice(10, 12)}` : ''}` : '—');

// Queries the hospital EMR over HL7 (QRY^A19, QRY^R02, SQM^S25) and shows what it holds for this patient.
export default function EmrRecordCard({ patientId }) {
  const [state, setState] = useState({ loading: false, error: null, data: null });
  const [showRaw, setShowRaw] = useState(false);

  const query = async () => {
    setState({ loading: true, error: null, data: null });
    try {
      setState({ loading: false, error: null, data: await api.get(`/hl7/emr/patients/${patientId}`) });
    } catch (err) {
      setState({ loading: false, error: err.message, data: null });
    }
  };

  const { data } = state;
  return (
    <div className="card emr-record-card">
      <div className="card-head">
        <div>
          <h3>Hospital EMR record</h3>
          <div className="hint">Live HL7 v2.5.1 query to the EMR over MLLP with mutual TLS: QRY^A19 (demographics), QRY^R02 (results), SQM^S25 (appointments).</div>
        </div>
        <button className="btn btn-primary btn-sm" onClick={query} disabled={state.loading}>
          {state.loading ? <span className="spinner" /> : <Icon name="message" size={14} />} Query EMR
        </button>
      </div>
      {(state.error || data) && (
        <div className="card-body stack" style={{ gap: 14 }}>
          {state.error && <div className="small" style={{ color: 'var(--danger)' }}>{state.error}</div>}
          {data && !data.found && <div className="small muted">The EMR has no record for this patient yet (QAK NF).</div>}
          {data?.found && (
            <>
              <div className="row" style={{ gap: 18, flexWrap: 'wrap' }}>
                {[
                  ['EMR MRN', data.demographics.mrn],
                  ['Name', data.demographics.name],
                  ['Birth date', data.demographics.birthDate],
                  ['Sex', data.demographics.sex],
                  ['National ID', data.demographics.nationalId],
                  ['Phone', data.demographics.phone],
                ].map(([label, value]) => (
                  <div key={label}>
                    <div className="small muted">{label}</div>
                    <div className="strong">{value || '—'}</div>
                  </div>
                ))}
              </div>

              <div>
                <div className="small strong" style={{ marginBottom: 6 }}>
                  Results in the EMR ({data.results.length})
                </div>
                {data.results.length === 0 && <div className="small muted">None.</div>}
                <div className="stack" style={{ gap: 6 }}>
                  {data.results.slice(-8).reverse().map((r) => (
                    <div key={r.placer} className="small">
                      <b>{r.service}</b> <span className="muted">#{r.placer} · {r.status === 'F' ? 'final' : r.status}</span>
                      <div className="muted">
                        {r.observations.map((o, i) => (
                          <span key={i} style={{ marginRight: 12, color: FLAG_TONE[o.flag] }}>
                            {o.type === 'TX' ? `${o.name}: ${o.value.slice(0, 90)}${o.value.length > 90 ? '…' : ''}` : `${o.name} ${o.value} ${o.unit}${o.flag && o.flag !== 'N' ? ` (${o.flag})` : ''}`}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="small strong" style={{ marginBottom: 6 }}>
                  Appointments in the EMR ({data.appointments.length})
                </div>
                {data.appointments.length === 0 && <div className="small muted">None.</div>}
                {data.appointments.slice(-6).reverse().map((a) => (
                  <div key={a.id} className="small">
                    {hl7Date(a.start)} · {a.service || 'Visit'} <span className="muted">({a.status || 'Booked'})</span>
                  </div>
                ))}
              </div>
            </>
          )}
          {data && (
            <div>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowRaw((v) => !v)}>
                {showRaw ? 'Hide' : 'Show'} HL7 messages
              </button>
              {showRaw &&
                data.messages.map((m, i) => (
                  <div key={i} className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
                    <div>
                      <div className="small muted">Sent</div>
                      <Hl7Raw text={m.query} />
                    </div>
                    <div>
                      <div className="small muted">EMR reply</div>
                      <Hl7Raw text={m.reply} />
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
