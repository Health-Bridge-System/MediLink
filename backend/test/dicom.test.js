// Unit tests for the PACS bridge with an in-memory Orthanc and Prisma
// (no database or Docker needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DicomService } from '../src/modules/dicom/dicom.service.js';
import { PacsUnavailableError } from '../src/modules/dicom/orthanc.client.js';

const UID = '2.25.1234';
const PACS_STUDY = 'aaaaaaaa-bbbbbbbb-cccccccc-dddddddd-eeeeeeee';
const INSTANCE = '11111111-22222222-33333333-44444444-55555555';

function fakes({ pacsHasStudy = true, pacsDown = false } = {}) {
  const study = {
    id: 7,
    dicomStudyUid: UID,
    series: [{ id: 70, seriesUid: '2.25.99', studyId: 7 }],
    item: { service: { modality: 'CT' }, order: { patientId: 3, patient: { id: 3, fullName: 'Aya Mahmoud', gender: 'FEMALE' } } },
  };
  const series = [];
  const calls = { modify: [], emitted: [] };
  const prisma = {
    imagingStudy: {
      findUnique: async ({ where }) => (where.id === 7 || where.dicomStudyUid === UID ? study : null),
      update: async () => study,
    },
    imagingSeries: {
      findUnique: async ({ where }) => study.series.find((s) => s.seriesUid === where.seriesUid) ?? null,
      update: async ({ data }) => series.push({ update: data }),
      create: async ({ data }) => series.push({ create: data }),
    },
  };
  const down = () => {
    throw new PacsUnavailableError('down');
  };
  const orthanc = {
    findStudy: async () => (pacsDown ? down() : pacsHasStudy ? PACS_STUDY : null),
    seriesOfStudy: async () => [
      { ID: 'series-1', Instances: [INSTANCE], MainDicomTags: { SeriesInstanceUID: '2.25.99', SeriesNumber: '1', Modality: 'CT', SeriesDescription: 'Axial' } },
    ],
    parentStudyOfInstance: async () => ({ MainDicomTags: { StudyInstanceUID: UID } }),
    instanceFile: async () => Buffer.from('dicom-bytes'),
    study: async () => ({ MainDicomTags: { StudyInstanceUID: '1.2.3.other' }, PatientMainDicomTags: { PatientID: 'X' } }),
    modifyStudy: async (id, replace) => calls.modify.push({ id, replace }),
    upload: async () => ({ ID: INSTANCE, ParentStudy: PACS_STUDY, Status: 'Success' }),
  };
  const events = { emit: async (name, payload) => calls.emitted.push({ name, payload }) };
  return { service: new DicomService({ prisma, events, orthanc, cdssUrl: '' }), calls, series };
}

const staff = { role: 'RADIOLOGIST', staffId: 1 };
const owner = { role: 'PATIENT', patientId: 3 };
const stranger = { role: 'PATIENT', patientId: 4 };

test('lists PACS series and links them to MediLink series by UID', async () => {
  const { service } = fakes();
  const out = await service.listSeries(staff, 7);
  assert.equal(out.available, true);
  assert.equal(out.series[0].medilinkSeriesId, 70);
  assert.deepEqual(out.series[0].instances, [INSTANCE]);
});

test('reports an unavailable PACS instead of failing', async () => {
  const { service } = fakes({ pacsDown: true });
  const out = await service.listSeries(staff, 7);
  assert.deepEqual(out, { available: false, pacs: 'down', series: [] });
});

test('patients can stream their own images only', async () => {
  const { service } = fakes();
  assert.equal((await service.instanceFile(owner, INSTANCE)).toString(), 'dicom-bytes');
  await assert.rejects(service.instanceFile(stranger, INSTANCE), { status: 403 });
});

test('uploads must be DICOM files', async () => {
  const { service } = fakes();
  await assert.rejects(service.upload(staff, 7, Buffer.from('not dicom')), { status: 400 });
  const dicom = Buffer.concat([Buffer.alloc(128), Buffer.from('DICM'), Buffer.alloc(16)]);
  assert.equal((await service.upload(staff, 7, dicom)).orthancStudyId, PACS_STUDY);
});

test('attach rewrites study UID and patient identity, syncs series and triggers CDSS', async () => {
  const { service, calls, series } = fakes();
  await service.attach(staff, 7, [PACS_STUDY]);
  assert.deepEqual(calls.modify[0].replace, { StudyInstanceUID: UID, PatientID: 'ML-00003', PatientName: 'MAHMOUD^AYA', PatientSex: 'F' });
  assert.equal(series[0].update.numInstances, 1);
  assert.equal(calls.emitted[0].name, 'imaging.study-stored');
});
