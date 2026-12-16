import { age, date, dateTime, humanize } from './format.js';

const esc = (v) =>
  String(v ?? '—').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Opens the signed radiology report as a one-page letter and starts printing (or "Save as PDF").
export function printReport(study) {
  const { report, item } = study;
  const order = item?.order ?? {};
  const patient = order.patient ?? {};
  const mrn = patient.id ? `ML-${String(patient.id).padStart(5, '0')}` : '—';
  const row = (label, value) => `<tr><th>${esc(label)}</th><td>${esc(value)}</td></tr>`;

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Radiology report ${esc(mrn)}</title><style>
@page { size: A4; margin: 18mm; }
body { font-family: Inter, Arial, sans-serif; color: #12303D; font-size: 11pt; line-height: 1.5; margin: 0; }
header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #0B7268; padding-bottom: 10px; }
.brand { font-size: 20pt; font-weight: 700; } .brand small { display: block; font-size: 8.5pt; letter-spacing: .14em; color: #4A5E66; font-weight: 600; }
.doc { text-align: right; font-size: 9pt; color: #4A5E66; } .doc b { display: block; font-size: 13pt; color: #12303D; }
table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 10pt; }
th { text-align: left; color: #4A5E66; font-weight: 600; width: 22%; padding: 4px 8px 4px 0; vertical-align: top; } td { padding: 4px 0; }
h2 { font-size: 11pt; text-transform: uppercase; letter-spacing: .08em; color: #0B7268; margin: 20px 0 6px; }
.text { white-space: pre-wrap; } .impression { font-weight: 600; font-size: 12pt; }
.sign { margin-top: 36px; border-top: 1px solid #C9D6D3; padding-top: 10px; font-size: 10pt; }
footer { margin-top: 30px; font-size: 8pt; color: #6B7D84; }
</style></head><body>
<header><div class="brand">MediLink<small>DIAGNOSTIC CENTER · LABORATORY &amp; IMAGING</small></div>
<div class="doc"><b>Radiology report</b>Study #${esc(study.id)} · ${esc(humanize(report.status))}</div></header>
<table>
${row('Patient', patient.fullName)}${row('MRN', mrn)}
${row('Sex / age', `${humanize(patient.gender ?? '')} · ${patient.birthDate ? `${age(patient.birthDate)} y (born ${date(patient.birthDate)})` : '—'}`)}
${row('Examination', `${item?.service?.name ?? '—'}${item?.service?.modality ? ` (${item.service.modality})` : ''}`)}
${row('Order', `#${order.id ?? '—'} · ${humanize(order.priority ?? '')} · ordered ${dateTime(order.orderDate)}`)}
${row('Referring doctor', order.doctor?.fullName)}${row('Study date', date(study.performedAt ?? study.createdAt))}
${row('Study UID', study.dicomStudyUid)}
</table>
<h2>Findings</h2><div class="text">${esc(report.findings)}</div>
<h2>Impression</h2><div class="text impression">${esc(report.impression)}</div>
<div class="sign">Reported and signed by <b>${esc(report.radiologist?.fullName)}</b>${report.signedAt ? ` on ${esc(dateTime(report.signedAt))}` : ''}</div>
<footer>Printed ${esc(dateTime(new Date()))} from MediLink. Decision-support (AI) results are advisory; this report is the radiologist's interpretation.</footer>
<script>window.onload = () => { window.print(); };</script>
</body></html>`;

  const win = window.open('', '_blank');
  if (!win) return false; // pop-up blocked
  win.document.write(html);
  win.document.close();
  return true;
}
