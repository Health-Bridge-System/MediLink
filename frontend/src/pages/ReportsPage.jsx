import { useState } from 'react';
import Donut from '../components/charts/Donut.jsx';
import HBars from '../components/charts/HBars.jsx';
import RevenueArea from '../components/charts/RevenueArea.jsx';
import Icon from '../components/ui/Icon.jsx';
import LoadState from '../components/ui/LoadState.jsx';
import PageHead from '../components/ui/PageHead.jsx';
import Stat from '../components/ui/Stat.jsx';
import { useApi } from '../hooks/useApi.js';
import { useEntrance } from '../hooks/useMotion.js';
import { qs } from '../lib/api.js';
import { date, humanize, minutesLabel, money } from '../lib/format.js';

const iso = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => iso(new Date(Date.now() - n * 86_400_000));
const pct = (v) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);

const PRESETS = [
  ['30 days', 29],
  ['90 days', 89],
  ['12 months', 364],
];

const TYPE_COLOR = { LAB: 'var(--lab)', RADIOLOGY: 'var(--imaging)' };
const STATUS_COLOR = {
  COMPLETED: 'var(--lab)',
  CHECKED_IN: 'var(--info)',
  SCHEDULED: 'var(--primary)',
  CANCELLED: 'var(--warn)',
  NO_SHOW: 'var(--danger)',
};

// Builds a CSV file from rows and downloads it.
function downloadCsv(name, rows) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const cell = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => cell(r[h])).join(','))].join('\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  link.download = `${name}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function Section({ title, hint, csv, children }) {
  return (
    <div className="card" data-animate>
      <div className="card-head">
        <div>
          <h3>{title}</h3>
          {hint && <div className="hint">{hint}</div>}
        </div>
        {csv && (
          <button className="btn btn-ghost btn-sm no-print" onClick={csv}>
            <Icon name="file" size={14} /> CSV
          </button>
        )}
      </div>
      <div className="card-body">{children}</div>
    </div>
  );
}

function Table({ head, rows }) {
  if (!rows.length) return <div className="small muted">No data in this period.</div>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Legend({ items }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      {items.map((s) => (
        <div key={s.label} className="row small" style={{ gap: 8 }}>
          <span style={{ width: 10, height: 10, borderRadius: 3, background: s.color, display: 'inline-block' }} />
          <span style={{ flex: 1 }}>{s.label}</span>
          <b>{s.text ?? s.value}</b>
        </div>
      ))}
    </div>
  );
}

export default function ReportsPage() {
  const [from, setFrom] = useState(daysAgo(89));
  const [to, setTo] = useState(iso(new Date()));
  const { data, error, loading, reload } = useApi(`/reports/analytics${qs({ from, to })}`);
  const scope = useEntrance([data]);

  const p = data?.patients;
  const f = data?.finance;
  const s = data?.performance;
  const period = data ? `${date(data.period.from)} – ${date(data.period.to)}` : '';

  return (
    <div ref={scope} className="stack reports-page">
      <PageHead
        title="Reports & analytics"
        subtitle={`Patient statistics, financial insights and system performance${period ? ` · ${period}` : ''}`}
        actions={
          <div className="row no-print" style={{ gap: 8, flexWrap: 'wrap' }}>
            <div className="segmented">
              {PRESETS.map(([label, n]) => (
                <button
                  key={label}
                  className={from === daysAgo(n) && to === iso(new Date()) ? 'on' : ''}
                  onClick={() => {
                    setFrom(daysAgo(n));
                    setTo(iso(new Date()));
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <input className="input" type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} aria-label="From" />
            <input className="input" type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} aria-label="To" />
            <button className="btn btn-primary btn-sm" onClick={() => window.print()}>
              <Icon name="file" size={14} /> Print / PDF
            </button>
          </div>
        }
      />

      <LoadState loading={loading} error={error} onRetry={reload}>
        {data && (
          <>
            <h2 className="section-title">Patient statistics</h2>
            <div className="grid grid-4">
              <Stat label="Registered patients" value={p.total} icon="users" tone="primary" foot={`${p.new} new in this period`} />
              <Stat label="Appointments" value={p.appointments.total} icon="calendar" tone="info" foot="Scheduled in this period" />
              <Stat label="Completion rate" value={Math.round((p.appointments.completionRate ?? 0) * 100)} format={(v) => `${Math.round(v)}%`} icon="check" tone="lab" foot="Appointments completed" />
              <Stat label="No-show rate" value={Math.round((p.appointments.noShowRate ?? 0) * 100)} format={(v) => `${Math.round(v)}%`} icon="alert" tone="warn" foot="Patients who did not attend" />
            </div>
            <div className="grid grid-3">
              <Section
                title="Patients by sex"
                csv={() => downloadCsv('patients-by-sex', Object.entries(p.byGender).map(([sex, count]) => ({ sex, count })))}
              >
                <div className="row" style={{ gap: 18, alignItems: 'center' }}>
                  <Donut
                    size={130}
                    thickness={18}
                    center={{ value: p.total, label: 'patients' }}
                    segments={[
                      { label: 'Female', value: p.byGender.FEMALE ?? 0, color: 'var(--imaging)' },
                      { label: 'Male', value: p.byGender.MALE ?? 0, color: 'var(--primary)' },
                    ]}
                  />
                </div>
              </Section>
              <Section title="Patients by age" csv={() => downloadCsv('patients-by-age', p.byAge)}>
                <HBars rows={p.byAge.map((a) => ({ label: a.band, value: a.count, color: 'var(--primary)' }))} />
              </Section>
              <Section
                title="Appointments by status"
                csv={() => downloadCsv('appointments-by-status', Object.entries(p.appointments.byStatus).map(([status, count]) => ({ status, count })))}
              >
                <HBars
                  rows={Object.entries(p.appointments.byStatus).map(([k, v]) => ({ label: humanize(k), value: v, color: STATUS_COLOR[k] ?? 'var(--primary)' }))}
                />
              </Section>
            </div>

            <h2 className="section-title">Financial insights</h2>
            <div className="grid grid-4">
              <Stat label="Invoiced" value={f.invoiced} format={money} icon="receipt" tone="primary" foot={`${f.invoices} invoices`} />
              <Stat label="Collected" value={f.collected} format={money} icon="wallet" tone="lab" foot={`${f.payments} payments`} />
              <Stat label="Collection rate" value={Math.round((f.collectionRate ?? 0) * 100)} format={(v) => `${Math.round(v)}%`} icon="pulse" tone="info" foot="Collected ÷ invoiced" />
              <Stat label="Outstanding now" value={f.outstanding} format={money} icon="clock" tone="warn" foot={`${f.openInvoices} open invoices`} />
            </div>
            <div className="grid grid-main">
              <Section title="Collected per month" hint="Payments received" csv={() => downloadCsv('revenue-by-month', f.byMonth)}>
                <RevenueArea data={f.byMonth.map((m) => ({ month: m.month, total: m.collected }))} />
                <Table head={['Month', 'Invoiced', 'Collected']} rows={f.byMonth.map((m) => [m.month, money(m.invoiced), money(m.collected)])} />
              </Section>
              <div className="stack">
                <Section title="Revenue by department" csv={() => downloadCsv('revenue-by-department', f.byServiceType)}>
                  <Legend items={f.byServiceType.map((t) => ({ label: t.type === 'LAB' ? 'Laboratory' : 'Radiology', text: `${money(t.total)} · ${t.count} tests`, color: TYPE_COLOR[t.type] }))} />
                </Section>
                <Section title="Payments by method" csv={() => downloadCsv('payments-by-method', f.byMethod)}>
                  <HBars rows={f.byMethod.map((m) => ({ label: humanize(m.method), sub: `${m.count} payments`, value: m.total, color: 'var(--lab)' }))} />
                </Section>
              </div>
            </div>
            <div className="grid grid-2">
              <Section title="Top services by revenue" csv={() => downloadCsv('top-services', f.topServices)}>
                <Table head={['Service', 'Dept.', 'Tests', 'Revenue']} rows={f.topServices.map((x) => [x.name, x.type === 'LAB' ? 'Lab' : 'Radiology', x.count, money(x.total)])} />
              </Section>
              <Section title="Revenue by diagnosis (ICD-10)" hint="ICD-10 code carried on each invoice line" csv={() => downloadCsv('revenue-by-icd10', f.byDiagnosis)}>
                <Table head={['ICD-10', 'Diagnosis', 'Items', 'Revenue']} rows={f.byDiagnosis.map((x) => [<b className="mono">{x.code}</b>, x.description ?? '—', x.count, money(x.total)])} />
              </Section>
            </div>

            <h2 className="section-title">System performance</h2>
            <div className="grid grid-4">
              {['LAB', 'RADIOLOGY'].map((type) => {
                const t = s.turnaround.find((x) => x.type === type);
                return (
                  <Stat
                    key={type}
                    label={`${type === 'LAB' ? 'Lab' : 'Imaging'} turnaround`}
                    value={t?.avgMinutes ?? null}
                    format={(v) => minutesLabel(Math.round(v))}
                    icon={type === 'LAB' ? 'flask' : 'scan'}
                    tone={type === 'LAB' ? 'lab' : 'imaging'}
                    foot={t ? `Average of ${t.completed} completed · longest ${minutesLabel(t.maxMinutes)}` : 'Nothing completed'}
                  />
                );
              })}
              <Stat label="CDSS acceptance" value={Math.round((s.cdss.acceptanceRate ?? 0) * 100)} format={(v) => `${Math.round(v)}%`} icon="brain" tone="info" foot={`${s.cdss.results} AI results · ${s.cdss.byReview.PENDING ?? 0} awaiting review`} />
              <Stat label="HL7 delivery" value={Math.round((s.hl7.ackRate ?? 0) * 100)} format={(v) => `${Math.round(v)}%`} icon="message" tone="primary" foot={`${s.hl7.acked} of ${s.hl7.sent} acknowledged · ${s.hl7.failed} failed`} />
            </div>
            <div className="grid grid-3">
              <Section title="Turnaround by department" csv={() => downloadCsv('turnaround', s.turnaround)}>
                <Table head={['Dept.', 'Completed', 'Average', 'Longest']} rows={s.turnaround.map((t) => [t.type === 'LAB' ? 'Lab' : 'Radiology', t.completed, minutesLabel(t.avgMinutes), minutesLabel(t.maxMinutes)])} />
              </Section>
              <Section title="CDSS alerts by severity" csv={() => downloadCsv('cdss-alerts', Object.entries(s.cdss.alertsBySeverity).map(([severity, count]) => ({ severity, count })))}>
                <HBars
                  rows={['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']
                    .filter((k) => s.cdss.alertsBySeverity[k])
                    .map((k) => ({ label: humanize(k), value: s.cdss.alertsBySeverity[k], color: k === 'CRITICAL' ? 'var(--danger)' : k === 'LOW' ? 'var(--info)' : 'var(--warn)' }))}
                />
              </Section>
              <Section title="Busiest hours" hint="Tests ordered by hour of day" csv={() => downloadCsv('orders-by-hour', s.ordersByHour)}>
                <HBars
                  rows={[...s.ordersByHour]
                    .sort((a, b) => b.count - a.count)
                    .slice(0, 6)
                    .map((h) => ({ label: `${String(h.hour).padStart(2, '0')}:00`, value: h.count, color: 'var(--primary)' }))}
                />
              </Section>
            </div>
          </>
        )}
      </LoadState>
    </div>
  );
}
