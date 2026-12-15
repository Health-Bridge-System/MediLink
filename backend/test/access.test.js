import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { disconnectPrisma, startServer } from './helpers.js';

let api;
before(async () => {
  api = await startServer();
});
after(async () => {
  await api.stop();
  await disconnectPrisma();
});

test('billing is handled by the front desk and administrators', async () => {
  for (const user of ['dr.salma', 'lab.mona', 'aya.mahmoud']) {
    const res = await api.request('GET', '/invoices', { token: await api.tokenFor(user) });
    assert.equal(res.status, 403, `${user} should not open billing`);
  }
  for (const user of ['admin', 'reception.rania']) {
    const res = await api.request('GET', '/invoices', { token: await api.tokenFor(user) });
    assert.equal(res.status, 200, `${user} should open billing`);
  }
});

test('non-admins get no revenue figures on the dashboard', async () => {
  for (const user of ['dr.salma', 'reception.rania']) {
    const res = await api.request('GET', '/reports/dashboard', { token: await api.tokenFor(user) });
    assert.equal(res.body.kpis.revenueMonth, null);
    assert.equal(res.body.revenueByMonth, null);
  }
  const admin = await api.request('GET', '/reports/dashboard', { token: await api.tokenFor('admin') });
  assert.equal(typeof admin.body.kpis.revenueMonth, 'number');
});

test("a patient can open their own record but not someone else's", async () => {
  const token = await api.tokenFor('aya.mahmoud');
  const me = await api.request('GET', '/auth/me', { token });
  const own = await api.request('GET', `/patients/${me.body.patientId}/history`, { token });
  assert.equal(own.status, 200);
  assert.ok(own.body.invoices.every((i) => i.patientId === me.body.patientId), 'patients see only their own bills');
  const other = await api.request('GET', `/patients/${me.body.patientId + 1}/history`, { token });
  assert.equal(other.status, 403);
});

test('only lab technicians can enter lab results', async () => {
  const res = await api.request('POST', '/results/items/1', { token: await api.tokenFor('rad.youssef'), body: { values: [{ testName: 'WBC', value: 5 }] } });
  assert.equal(res.status, 403);
});

test('a doctor sees and updates only the appointments booked with them', async () => {
  const salma = await api.tokenFor('dr.salma');
  const me = await api.request('GET', '/auth/me', { token: salma });
  const own = await api.request('GET', '/appointments?pageSize=100', { token: salma });
  assert.equal(own.status, 200);
  assert.ok(own.body.items.length > 0);
  assert.ok(own.body.items.every((a) => a.staff?.id === me.body.staffId), 'only her own appointments');

  const all = await api.request('GET', '/appointments?pageSize=100', { token: await api.tokenFor('reception.rania') });
  const other = all.body.items.find((a) => a.staff && a.staff.id !== me.body.staffId);
  assert.ok(other, 'the front desk sees other doctors too');
  const res = await api.request('PATCH', `/appointments/${other.id}/status`, { token: salma, body: { status: 'CANCELLED' } });
  assert.equal(res.status, 403);
});

test('a patient pays only their own invoices online and edits only their contact details', async () => {
  const patient = await api.tokenFor('aya.mahmoud');
  const me = await api.request('GET', '/auth/me', { token: patient });
  const history = await api.request('GET', `/patients/${me.body.patientId}/history`, { token: patient });
  const own = history.body.invoices[0];
  assert.equal((await api.request('GET', `/invoices/${own.id}`, { token: patient })).status, 200);
  assert.equal((await api.request('GET', '/invoices', { token: patient })).status, 403);

  const admin = await api.tokenFor('admin');
  const all = await api.request('GET', '/invoices?pageSize=50', { token: admin });
  const other = all.body.items.find((i) => i.patientId !== me.body.patientId);
  assert.equal((await api.request('GET', `/invoices/${other.id}`, { token: patient })).status, 403);
  const cash = await api.request('POST', `/invoices/${own.id}/payments`, { token: patient, body: { amount: 1, method: 'CASH' } });
  assert.equal(cash.status, 400);

  const before = await api.request('GET', `/patients/${me.body.patientId}`, { token: patient });
  const edited = await api.request('PATCH', `/patients/${me.body.patientId}`, { token: patient, body: { fullName: 'Someone Else', address: before.body.address ?? 'Cairo' } });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.fullName, before.body.fullName);
  assert.equal((await api.request('PATCH', `/patients/${other.patientId}`, { token: patient, body: { address: 'x' } })).status, 403);
});
