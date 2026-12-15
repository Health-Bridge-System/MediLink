import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { disconnectPrisma, startServer } from './helpers.js';

let api;
before(async () => {
  api = await startServer();
});
after(async () => {
  await api.stop();
  await disconnectPrisma();
});

test('PACS health endpoint is available and synthetic study creation is disabled', async () => {
  const radiologist = await api.tokenFor('rad.youssef');

  const status = await api.request('GET', '/imaging/pacs/status', { token: radiologist });
  assert.equal(status.status, 200);
  assert.equal(typeof status.body.connected, 'boolean');

  // A study can now be created only by uploading real DICOM instances and
  // finalizing the resulting Orthanc study; the old fake-series endpoint is gone.
  const synthetic = await api.request('POST', '/imaging/studies', {
    token: radiologist,
    body: { itemId: 1, series: [{ bodyPart: 'CHEST', description: 'Fake PA view' }] },
  });
  assert.equal(synthetic.status, 404);
});

// Makes a fresh copy of a DICOM file set with new study and series UIDs, so the
// test can upload the same phantom on every run without clashing in the PACS.
function readUid(buffer, group, element) {
  const tag = Buffer.from([group & 0xff, group >> 8, element & 0xff, element >> 8, 0x55, 0x49]); // (gggg,eeee) VR "UI"
  const at = buffer.indexOf(tag);
  const length = buffer.readUInt16LE(at + 6);
  return buffer.toString('latin1', at + 8, at + 8 + length).replace(/\0+$/, '');
}

function freshCopies(files) {
  const first = files[0];
  const swaps = [readUid(first, 0x0020, 0x000d), readUid(first, 0x0020, 0x000e)].map((uid) => {
    const tail = String(Date.now() + Math.floor(Math.random() * 1e6)).slice(-6);
    return [Buffer.from(uid), Buffer.from(uid.slice(0, -6) + tail)];
  });
  return files.map((file) => {
    const copy = Buffer.from(file);
    for (const [from, to] of swaps) {
      for (let at = copy.indexOf(from); at !== -1; at = copy.indexOf(from, at + 1)) to.copy(copy, at);
    }
    return copy;
  });
}

// Doctor orders a chest CT -> radiologist uploads real DICOM to the PACS ->
// CDSS applies the chest CT rules -> viewer loads the volume -> annotation saved.
test('a chest CT goes from upload to guideline-based CDSS findings', async (t) => {
  const radiologist = await api.tokenFor('rad.youssef');
  const status = await api.request('GET', '/imaging/pacs/status', { token: radiologist });
  if (!status.body.connected) return t.skip('Orthanc PACS is not running (docker compose up -d)');

  const doctor = await api.tokenFor('dr.salma');
  const services = await api.request('GET', '/services', { token: doctor });
  const ct = (services.body.items ?? services.body).find((s) => s.name === 'CT Chest');
  const order = await api.request('POST', '/orders', { token: doctor, body: { patientId: 6, serviceIds: [ct.id] } });
  assert.equal(order.status, 201);
  const itemId = order.body.items[0].id;

  const folder = fileURLToPath(new URL('../../sample-data/chest-ct-baseline/', import.meta.url));
  const files = freshCopies(readdirSync(folder).filter((f) => f.endsWith('.dcm')).sort().map((f) => readFileSync(folder + f)));
  let orthancStudyId;
  let expected;
  for (const file of files) {
    const res = await fetch(`${api.base}/imaging/orders/${itemId}/instances`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${radiologist}`, 'Content-Type': 'application/dicom', ...(expected && { 'X-Expected-Study-Uid': expected }) },
      body: file,
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    orthancStudyId = body.orthancStudyId;
    expected = body.dicomStudyUid;
  }

  const study = await api.request('POST', `/imaging/orders/${itemId}/finalize`, { token: radiologist, body: { orthancStudyId } });
  assert.equal(study.status, 201);
  assert.equal(study.body.series[0].numInstances, 80);

  const result = study.body.cdssResults[0];
  // The U-Net segments the lungs (AI); the published rules then run inside that mask.
  assert.equal(result.modelName, 'lungmask-U-Net-R231 + ChestCT-Guidelines-v1');
  assert.equal(result.details.ai.task, 'lung segmentation');
  assert.ok(result.details.findings.some((f) => f.code === 'AI_SEGMENTATION'));
  assert.ok(result.details.scores['AI vs threshold agreement (Dice)'] >= 0.8);
  assert.match(result.prediction, /Emphysema pattern/);
  assert.match(result.prediction, /nodule/);
  assert.ok(result.details.findings.some((f) => f.code === 'LUNG_NODULE' && /Fleischner/.test(f.detail)));

  const seriesId = study.body.series[0].id;
  const volume = await fetch(`${api.base}/imaging/series/${seriesId}/volume`, { headers: { Authorization: `Bearer ${doctor}` } });
  assert.equal(volume.status, 200);
  const meta = JSON.parse(volume.headers.get('x-volume-meta'));
  assert.deepEqual(meta.shape, [80, 256, 256]);
  assert.equal((await volume.arrayBuffer()).byteLength, 80 * 256 * 256 * 2);

  const note = await api.request('POST', `/imaging/series/${seriesId}/annotations`, {
    token: radiologist,
    body: { type: 'LENGTH', geometry: { points: [{ x: 10, y: 10 }, { x: 20, y: 10 }], value: 14, unit: 'mm', slice: 26, plane: 'axial' }, note: 'Nodule' },
  });
  assert.equal(note.status, 201);
  const otherDoctor = await api.request('DELETE', `/imaging/annotations/${note.body.id}`, { token: doctor });
  assert.equal(otherDoctor.status, 403);
  const removed = await api.request('DELETE', `/imaging/annotations/${note.body.id}`, { token: radiologist });
  assert.equal(removed.status, 204);

  const patient = await api.tokenFor('aya.mahmoud');
  const blocked = await fetch(`${api.base}/imaging/series/${seriesId}/volume`, { headers: { Authorization: `Bearer ${patient}` } });
  assert.equal(blocked.status, 403);

  // Only an administrator can remove a study; the order then reopens for a new upload.
  const notAllowed = await api.request('DELETE', `/imaging/studies/${study.body.id}`, { token: radiologist });
  assert.equal(notAllowed.status, 403);
  const admin = await api.tokenFor('admin');
  const removedStudy = await api.request('DELETE', `/imaging/studies/${study.body.id}`, { token: admin });
  assert.equal(removedStudy.status, 200);
  assert.equal(removedStudy.body.pacs, 'deleted from the PACS');
  const gone = await api.request('GET', `/imaging/studies/${study.body.id}`, { token: admin });
  assert.equal(gone.status, 404);
  const reopened = await api.request('GET', `/orders/${order.body.id}`, { token: admin });
  assert.equal(reopened.body.items[0].status, 'ORDERED');
});

// Doctor orders a chest X-ray -> radiologist uploads it -> the DenseNet classifier
// scores 18 findings and returns a Grad-CAM map. The NIH sample image is labelled cardiomegaly.
test('a chest X-ray is classified by the AI model with a Grad-CAM map', async (t) => {
  const radiologist = await api.tokenFor('rad.youssef');
  const status = await api.request('GET', '/imaging/pacs/status', { token: radiologist });
  if (!status.body.connected) return t.skip('Orthanc PACS is not running (docker compose up -d)');

  const doctor = await api.tokenFor('dr.salma');
  const services = await api.request('GET', '/services', { token: doctor });
  const xray = (services.body.items ?? services.body).find((s) => s.name === 'Chest X-ray (PA)');
  const order = await api.request('POST', '/orders', { token: doctor, body: { patientId: 6, serviceIds: [xray.id] } });
  assert.equal(order.status, 201);
  const itemId = order.body.items[0].id;

  const [file] = freshCopies([readFileSync(fileURLToPath(new URL('../../sample-data/chest-xray/chest-xray-pa.dcm', import.meta.url)))]);
  const upload = await fetch(`${api.base}/imaging/orders/${itemId}/instances`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${radiologist}`, 'Content-Type': 'application/dicom' },
    body: file,
  });
  assert.equal(upload.status, 201);
  const { orthancStudyId } = await upload.json();

  const study = await api.request('POST', `/imaging/orders/${itemId}/finalize`, { token: radiologist, body: { orthancStudyId } });
  assert.equal(study.status, 201);
  const result = study.body.cdssResults[0];
  assert.equal(result.details.kind, 'xray_ai');
  assert.match(result.modelName, /densenet121/);
  assert.equal(Object.keys(result.details.scores).length, 18);
  assert.match(result.prediction, /Cardiomegaly/);
  assert.match(result.details.heatmap, /^data:image\/png;base64,/);
  assert.ok(result.details.checks.length > 0, 'quality checks still run next to the AI');
});
