import { Link, useParams } from 'react-router-dom';
import EmrRecordCard from '../components/EmrRecordCard.jsx';
import PatientRecord from '../components/PatientRecord.jsx';
import Icon from '../components/ui/Icon.jsx';
import { useAuth } from '../lib/AuthContext.jsx';

export default function PatientDetailPage() {
  const { id } = useParams();
  const { is } = useAuth();
  return (
    <div className="stack">
      <Link to="/patients" className="small strong row" style={{ gap: 4 }}>
        <Icon name="chevronRight" size={14} style={{ transform: 'rotate(180deg)' }} /> All patients
      </Link>
      <PatientRecord key={id} patientId={Number(id)} />
      {is('ADMIN', 'DOCTOR') && <EmrRecordCard key={`emr-${id}`} patientId={Number(id)} />}
    </div>
  );
}
