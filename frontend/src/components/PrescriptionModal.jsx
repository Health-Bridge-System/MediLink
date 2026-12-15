import { useState } from 'react';
import Field from './ui/Field.jsx';
import Icon from './ui/Icon.jsx';
import Modal from './ui/Modal.jsx';
import { api } from '../lib/api.js';
import { useToast } from '../lib/ToastContext.jsx';

const EMPTY_DRUG = { drugName: '', dose: '', frequency: '', durationDays: '' };

// A doctor writes a prescription: one or more medications plus the treatment plan.
export default function PrescriptionModal({ patient, onClose, onSaved }) {
  const toast = useToast();
  const [drugs, setDrugs] = useState([{ ...EMPTY_DRUG }]);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const update = (i, key, value) => setDrugs(drugs.map((d, j) => (j === i ? { ...d, [key]: value } : d)));

  const submit = async () => {
    const items = drugs
      .filter((d) => d.drugName.trim())
      .map((d) => ({
        drugName: d.drugName.trim(),
        ...(d.dose.trim() && { dose: d.dose.trim() }),
        ...(d.frequency.trim() && { frequency: d.frequency.trim() }),
        ...(d.durationDays && { durationDays: Number(d.durationDays) }),
      }));
    if (!items.length) return setError('Add at least one medication.');
    if (items.some((d) => d.drugName.length < 2)) return setError('Each medication needs a name.');
    setError('');
    setBusy(true);
    try {
      await api.post('/prescriptions', { patientId: patient.id, items, ...(notes.trim() && { notes: notes.trim() }) });
      toast.success('Prescription saved', `${items.length} medication${items.length > 1 ? 's' : ''} for ${patient.fullName}`);
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`New prescription · ${patient.fullName}`}
      onClose={onClose}
      width={720}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy && <span className="spinner" />}
            Save prescription
          </button>
        </>
      }
    >
      <div className="stack">
        {drugs.map((d, i) => (
          <div key={i} className="row" style={{ gap: 8, alignItems: 'flex-end', flexWrap: 'nowrap' }}>
            <Field label={i === 0 ? 'Medication' : ''} style={{ flex: 2 }}>
              <input className="input" placeholder="e.g. Amlodipine" value={d.drugName} onChange={(e) => update(i, 'drugName', e.target.value)} />
            </Field>
            <Field label={i === 0 ? 'Dose' : ''} style={{ flex: 1 }}>
              <input className="input" placeholder="5 mg" value={d.dose} onChange={(e) => update(i, 'dose', e.target.value)} />
            </Field>
            <Field label={i === 0 ? 'Frequency' : ''} style={{ flex: 1.3 }}>
              <input className="input" placeholder="Once daily" value={d.frequency} onChange={(e) => update(i, 'frequency', e.target.value)} />
            </Field>
            <Field label={i === 0 ? 'Days' : ''} style={{ width: 80 }}>
              <input className="input" inputMode="numeric" placeholder="30" value={d.durationDays} onChange={(e) => update(i, 'durationDays', e.target.value.replace(/\D/g, ''))} />
            </Field>
            <button
              className="btn btn-ghost btn-sm"
              aria-label="Remove medication"
              disabled={drugs.length === 1}
              onClick={() => setDrugs(drugs.filter((_, j) => j !== i))}
              style={{ marginBottom: 4 }}
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
        <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setDrugs([...drugs, { ...EMPTY_DRUG }])} disabled={drugs.length >= 15}>
          <Icon name="plus" size={14} /> Add medication
        </button>
        <Field label="Treatment plan and instructions">
          <textarea className="input" rows={4} placeholder="Diet, follow-up visit, tests to repeat, warning signs…" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
        </Field>
        {error && <div className="small" style={{ color: 'var(--danger)' }}>{error}</div>}
      </div>
    </Modal>
  );
}
