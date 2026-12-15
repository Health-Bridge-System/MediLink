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

test('analytics report is admin-only and its totals agree', async () => {
  const doctor = await api.tokenFor('dr.salma');
  const denied = await api.request('GET', '/reports/analytics', { token: doctor });
  assert.equal(denied.status, 403);

  const admin = await api.tokenFor('admin');
  const res = await api.request('GET', '/reports/analytics?from=2020-01-01', { token: admin });
  assert.equal(res.status, 200);
  const { patients, finance, performance } = res.body;

  assert.equal(Object.values(patients.byGender).reduce((a, b) => a + b, 0), patients.total);
  assert.equal(patients.byAge.reduce((a, b) => a + b.count, 0), patients.total);
  const byDept = finance.byServiceType.reduce((a, b) => a + b.total, 0);
  assert.ok(Math.abs(byDept - finance.invoiced) < 0.01, `department revenue ${byDept} should equal invoiced ${finance.invoiced}`);
  const byMethod = finance.byMethod.reduce((a, b) => a + b.total, 0);
  assert.ok(Math.abs(byMethod - finance.collected) < 0.01);
  assert.ok(performance.hl7.acked <= performance.hl7.sent);

  const bad = await api.request('GET', '/reports/analytics?from=2026-12-10&to=2026-01-01', { token: admin });
  assert.equal(bad.status, 400);
});
