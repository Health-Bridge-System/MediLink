import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { disconnectPrisma, startServer } from './helpers.js';

// Needs the EMR container (docker compose up -d emr); skipped when it is not running.
const emrUp = await new Promise((resolve) => {
  const s = net.connect(Number(process.env.EMR_HL7_PORT ?? 2575), process.env.EMR_HL7_HOST ?? 'localhost');
  s.on('connect', () => (s.end(), resolve(true)));
  s.on('error', () => resolve(false));
});

let api;
before(async () => {
  api = await startServer();
});
after(async () => {
  await api.stop();
  await disconnectPrisma();
});

test('registering a patient sends ADT^A04 to the EMR, which can then be queried over HL7', { skip: !emrUp && 'EMR not running' }, async () => {
  const reception = await api.tokenFor('reception.rania');
  const nationalId = `2990101${String(Date.now()).slice(-7)}`;
  const created = await api.request('POST', '/patients', {
    token: reception,
    body: { fullName: 'Hl7 Test Patient', nationalId, birthDate: '1999-01-01', gender: 'FEMALE', phone: '01000000000', address: 'Cairo' },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));

  const admin = await api.tokenFor('admin');
  const log = await api.request('GET', '/hl7/messages?messageType=ADT^A04&pageSize=5', { token: admin });
  const adt = log.body.items.find((m) => m.patientId === created.body.id);
  assert.equal(adt.status, 'ACKED');
  assert.equal(adt.ackCode, 'AA');

  const emr = await api.request('GET', `/hl7/emr/patients/${created.body.id}`, { token: admin });
  assert.equal(emr.status, 200);
  assert.equal(emr.body.found, true);
  assert.equal(emr.body.demographics.nationalId, nationalId);
  assert.equal(emr.body.demographics.birthDate, '1999-01-01');
  assert.equal(emr.body.messages.length, 3);

  const lab = await api.tokenFor('lab.karim');
  const denied = await api.request('GET', `/hl7/emr/patients/${created.body.id}`, { token: lab });
  assert.equal(denied.status, 403);
});
