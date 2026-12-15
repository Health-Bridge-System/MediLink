import { defineModule } from '../../common/utils/define-module.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { Roles } from '../../common/guards/roles.guard.js';
import { idParam, validate } from '../../common/pipes/zod-validation.pipe.js';
import { ImagingController } from './imaging.controller.js';
import { ImagingService } from './imaging.service.js';
import { OrthancClient } from './orthanc.client.js';
import { createAnnotationDto, finalizeStudyDto, itemIdParam, queryStudiesDto, upsertReportDto } from './dto/imaging.dto.js';

export default defineModule({
  name: 'imaging',
  path: '/imaging',
  providers: {
    orthancClient: (c) => new OrthancClient({
      url: c.resolve('config').ORTHANC_URL,
      username: c.resolve('config').ORTHANC_USERNAME,
      password: c.resolve('config').ORTHANC_PASSWORD,
    }),
    imagingService: (c) => new ImagingService({
      prisma: c.resolve('prisma'),
      events: c.resolve('events'),
      pacsClient: c.resolve('orthancClient'),
      cdss: { url: c.resolve('config').CDSS_URL, apiKey: c.resolve('config').CDSS_API_KEY },
      demoMode: c.resolve('config').DEMO_MODE,
    }),
  },
  routes: (r, c) => {
    const controller = new ImagingController({ imagingService: c.resolve('imagingService'), events: c.resolve('events') });
    r.use(JwtAuthGuard);
    r.get('/pacs/status', Roles('RADIOLOGIST', 'DOCTOR', 'ADMIN'), controller.pacsStatus);
    r.get('/studies', Roles('RADIOLOGIST', 'DOCTOR', 'ADMIN'), validate({ query: queryStudiesDto }), controller.findAll);
    r.get('/studies/:id', validate({ params: idParam }), controller.findOne);
    r.post('/orders/:itemId/instances', Roles('RADIOLOGIST'), validate({ params: itemIdParam }), controller.uploadInstance);
    r.post('/orders/:itemId/finalize', Roles('RADIOLOGIST'), validate({ params: itemIdParam, body: finalizeStudyDto }), controller.finalizeUpload);
    r.post('/studies/:id/analyze', Roles('RADIOLOGIST', 'DOCTOR'), validate({ params: idParam }), controller.reanalyze);
    r.put('/studies/:id/report', Roles('RADIOLOGIST'), validate({ params: idParam, body: upsertReportDto }), controller.upsertReport);
    r.delete('/studies/:id', Roles('ADMIN'), validate({ params: idParam }), controller.removeStudy);
    r.get('/series/:id/volume', validate({ params: idParam }), controller.volume);
    r.delete('/annotations/:id', Roles('RADIOLOGIST', 'DOCTOR'), validate({ params: idParam }), controller.removeAnnotation);
    r.post('/series/:id/annotations', Roles('RADIOLOGIST', 'DOCTOR'), validate({ params: idParam, body: createAnnotationDto }), controller.addAnnotation);
  },
});
