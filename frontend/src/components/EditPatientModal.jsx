import { useState } from 'react';
import Field from './ui/Field.jsx';
import Modal from './ui/Modal.jsx';
import { api } from '../lib/api.js';
import { check, patientSchema } from '../lib/schemas.js';
import { useToast } from '../lib/ToastContext.jsx';

const contactSchema = patientSchema.pick({ phone: true, email: true, address: true });
const staffSchema = patientSchema.omit({ nationalId: true });

// Patients edit their contact details; staff can also correct name, birth date and sex.
// The national ID is fixed after registration.
export default function EditPatientModal({ patient, contactOnly, onClose, onSaved }) {
  const toast = useToast();
  const [values, setValues] = useState({
    fullName: patient.fullName,
    birthDate: patient.birthDate.slice(0, 10),
    gender: patient.gender,
    phone: patient.phone ?? '',
    email: patient.email ?? '',
    address: patient.address ?? '',
  });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setValues({ ...values, [key]: e.target.value });

  const submit = async () => {
    const { data, errors: errs } = check(contactOnly ? contactSchema : staffSchema, contactOnly ? { phone: values.phone, email: values.email, address: values.address } : values);
    setErrors(errs);
    if (!data) return;
    setBusy(true);
    try {
      const saved = await api.patch(`/patients/${patient.id}`, { ...data, phone: data.phone ?? '', email: data.email ?? '', address: data.address ?? '' });
      toast.success('Details saved');
      onSaved(saved);
    } catch (err) {
      setErrors(err.fieldErrors ?? {});
      toast.error('Could not save', err.message);
      setBusy(false);
    }
  };

  return (
    <Modal
      title={contactOnly ? 'My contact details' : 'Edit patient details'}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy && <span className="spinner" />}
            Save
          </button>
        </>
      }
    >
      <div className="form-grid">
        {!contactOnly && (
          <>
            <Field label="Full name" error={errors.fullName} className="span-2">
              <input className="input" value={values.fullName} onChange={set('fullName')} />
            </Field>
            <Field label="Birth date" error={errors.birthDate}>
              <input className="input" type="date" value={values.birthDate} onChange={set('birthDate')} max={new Date().toISOString().slice(0, 10)} />
            </Field>
            <Field label="Sex" error={errors.gender}>
              <select className="select" value={values.gender} onChange={set('gender')}>
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
              </select>
            </Field>
          </>
        )}
        <Field label="Phone" error={errors.phone}>
          <input className="input" inputMode="tel" placeholder="+201…" value={values.phone} onChange={set('phone')} />
        </Field>
        <Field label="Email" error={errors.email}>
          <input className="input" type="email" value={values.email} onChange={set('email')} />
        </Field>
        <Field label="Address" error={errors.address} className="span-2">
          <input className="input" value={values.address} onChange={set('address')} />
        </Field>
      </div>
      {contactOnly && <p className="small muted" style={{ marginTop: 10 }}>To correct your name, birth date or national ID, please ask the front desk.</p>}
    </Modal>
  );
}
