import express from 'express';
import { defineModule } from '../../common/utils/define-module.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { Roles, STAFF_ROLES } from '../../common/guards/roles.guard.js';
import { idParam, validate } from '../../common/pipes/zod-validation.pipe.js';
import { DicomController } from './dicom.controller.js';
import { DicomService } from './dicom.service.js';
import { attachDto, heatmapParam, instanceParam, patientParam } from './dto/dicom.dto.js';
import { OrthancClient } from './orthanc.client.js';

// Phase 3: PACS bridge for the DICOM viewer and the Python CDSS service.
// Settings come straight from the environment so no shared config file changes;
// the defaults match docker-compose.imaging.yml.
const env = (name, fallback) => process.env[name] || fallback;

export default defineModule({
  name: 'dicom',
  path: '/dicom',
  providers: {
    orthancClient: () =>
      new OrthancClient({
        url: env('ORTHANC_URL', 'http://localhost:8042'),
        user: env('ORTHANC_USER', 'medilink'),
        password: env('ORTHANC_PASSWORD', 'medilink_pacs'),
      }),
    dicomService: (c) =>
      new DicomService({
        prisma: c.resolve('prisma'),
        events: c.resolve('events'),
        orthanc: c.resolve('orthancClient'),
        cdssUrl: c.resolve('config').CDSS_URL,
      }),
  },
  routes: (r, c) => {
    const controller = new DicomController({ dicomService: c.resolve('dicomService'), events: c.resolve('events') });
    const manage = Roles('RADIOLOGIST', 'ADMIN');
    const rawDicom = express.raw({ type: ['application/dicom', 'application/octet-stream'], limit: '200mb' });

    r.use(JwtAuthGuard);
    r.get('/health', Roles(...STAFF_ROLES), controller.health);
    r.get('/studies/:id', validate({ params: idParam }), controller.listSeries);
    r.get('/instances/:instanceId/file', validate({ params: instanceParam }), controller.instanceFile);
    r.post('/studies/:id/instances', manage, validate({ params: idParam }), rawDicom, controller.upload);
    r.post('/studies/:id/attach', manage, validate({ params: idParam, body: attachDto }), controller.attach);
    r.post('/studies/:id/sync', manage, validate({ params: idParam }), controller.sync);
    r.post('/studies/:id/demo', manage, validate({ params: idParam }), controller.generateDemo);
    r.get('/studies/:id/analysis', Roles(...STAFF_ROLES), validate({ params: idParam }), controller.analysis);
    r.get('/heatmaps/:name', Roles(...STAFF_ROLES), validate({ params: heatmapParam }), controller.heatmap);
    r.get('/patients/:patientId/studies', validate({ params: patientParam }), controller.patientStudies);
  },
});
