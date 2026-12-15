import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emr, EmrStore } from '../emr.js';
import { startMllp } from '../server.js';
import { buildQuery, sendMllp } from '../client.js';
import { parse, comp, field } from '../hl7.js';

const ADT = [
  'MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261210120000||ADT^A04^ADT_A01|T1|P|2.5.1',
  'EVN|A04|20261210120000',
  'PID|1||42^^^MEDILINK^MR~29801011234567^^^EG^NI||Hassan^Mona||19980101|F|||Giza||01001234567',
  'PV1|1|O',
].join('\r');

const ORU = [
  'MSH|^~\\&|MEDILINK|LAB_IMAGING|EMR_SIM|HOSPITAL|20261210130000||ORU^R01^ORU_R01|T2|P|2.5.1',
  'PID|1||42^^^MEDILINK^MR||Hassan^Mona||19980101|F',
  'OBR|1|7-9||LAB001^Complete Blood Count^MEDILINK|||20261210130000||||||||||||||||||F',
  'OBX|1|NM|Hemoglobin||9.1|g/dL|12-16|L|||F',
].join('\r');

const fresh = () => new Emr(new EmrStore(null));

test('stores a patient from ADT^A04 and acknowledges with AA', () => {
  const emr = fresh();
  const reply = parse(emr.handle(ADT));
  assert.equal(field(reply.get('MSA'), 1), 'AA');
  assert.equal(field(reply.get('MSA'), 2), 'T1');
  assert.equal(emr.data.patients['42'].givenName, 'Mona');
  assert.equal(emr.data.patients['42'].birthDate, '1998-01-01');
});

test('files results from ORU^R01 and returns them to a QRY^R02 query', () => {
  const emr = fresh();
  emr.handle(ADT);
  emr.handle(ORU);
  const reply = parse(emr.handle(buildQuery('results', '42')));
  assert.equal(comp(reply.get('MSH'), 9, 1), 'ORF');
  assert.equal(field(reply.get('QAK'), 2), 'OK');
  assert.equal(comp(reply.get('OBX'), 3), 'Hemoglobin');
  assert.equal(field(reply.get('OBX'), 8), 'L');
});

test('answers an unknown patient with QAK NF', () => {
  const reply = parse(fresh().handle(buildQuery('demographics', '999')));
  assert.equal(field(reply.get('QAK'), 2), 'NF');
  assert.equal(reply.get('PID'), undefined);
});

test('rejects unsupported message types with AR and bad content with AE', () => {
  const emr = fresh();
  const unsupported = ADT.replace('ADT^A04^ADT_A01', 'MFN^M02^MFN_M01');
  assert.equal(field(parse(emr.handle(unsupported)).get('MSA'), 1), 'AR');
  const noPid = ADT.split('\r').filter((s) => !s.startsWith('PID')).join('\r');
  assert.equal(field(parse(emr.handle(noPid)).get('MSA'), 1), 'AE');
});

test('exchanges messages over a real MLLP connection', async () => {
  const emr = fresh();
  const server = await startMllp(0, emr);
  const port = server.address().port;
  try {
    const ack = parse(await sendMllp(ADT, { host: '127.0.0.1', port }));
    assert.equal(field(ack.get('MSA'), 1), 'AA');
    const record = parse(await sendMllp(buildQuery('demographics', '42'), { host: '127.0.0.1', port }));
    assert.equal(comp(record.get('PID'), 5, 2), 'Mona');
  } finally {
    server.close();
  }
});

test('MLLP over mutual TLS accepts only clients with a certificate from the CA', async (t) => {
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emr-tls-'));
  const ssl = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: 'ignore' });
  try {
    ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=Test CA', '-keyout', 'ca.key', '-out', 'ca.crt');
    for (const [name, ext] of [['server', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], ['client', 'extendedKeyUsage=clientAuth']]) {
      fs.writeFileSync(path.join(dir, `${name}.ext`), ext);
      ssl('req', '-newkey', 'rsa:2048', '-nodes', '-subj', `/CN=${name}`, '-keyout', `${name}.key`, '-out', `${name}.csr`);
      ssl('x509', '-req', '-in', `${name}.csr`, '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '1', '-extfile', `${name}.ext`, '-out', `${name}.crt`);
    }
  } catch {
    t.skip('openssl not available');
    return;
  }
  const read = (f) => fs.readFileSync(path.join(dir, f));
  const emr = new Emr(new EmrStore(null));
  const server = await startMllp(0, emr, { cert: read('server.crt'), key: read('server.key'), ca: read('ca.crt'), requestCert: true, rejectUnauthorized: true });
  const { port } = server.address();
  try {
    const ok = parse(await sendMllp(ADT, { host: '127.0.0.1', port, tlsOptions: { ca: read('ca.crt'), cert: read('client.crt'), key: read('client.key'), servername: 'localhost' } }));
    assert.equal(field(ok.get('MSA'), 1), 'AA');
    await assert.rejects(sendMllp(ADT, { host: '127.0.0.1', port, timeoutMs: 2000, tlsOptions: { ca: read('ca.crt'), servername: 'localhost' } }));
    await assert.rejects(sendMllp(ADT, { host: '127.0.0.1', port, timeoutMs: 2000, tlsOptions: null }));
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the console requires the configured sign-in', async () => {
  const { isAuthorized } = await import('../server.js');
  const basic = (u, p) => `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}`;
  assert.equal(isAuthorized(basic('admin', 's3cret'), 'admin', 's3cret'), true);
  assert.equal(isAuthorized(basic('admin', 'wrong'), 'admin', 's3cret'), false);
  assert.equal(isAuthorized('', 'admin', 's3cret'), false);
  assert.equal(isAuthorized(basic('admin', ''), undefined, undefined), false);
});
