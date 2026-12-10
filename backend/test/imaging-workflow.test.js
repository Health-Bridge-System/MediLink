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
