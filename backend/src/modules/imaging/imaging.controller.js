import { BadRequestException } from '../../common/exceptions/http.exception.js';
import { audit } from '../../common/utils/audit.js';

const MAX_DICOM_BYTES = 200 * 1024 * 1024;

async function readDicomBody(req) {
  const contentType = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/dicom' && contentType !== 'application/octet-stream') {
    throw new BadRequestException('Upload one DICOM file with Content-Type application/dicom.');
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_DICOM_BYTES) {
      throw new BadRequestException('DICOM instance is larger than the 200 MB upload limit.');
    }
    chunks.push(chunk);
  }
  if (!size) throw new BadRequestException('The uploaded DICOM file is empty.');
  return Buffer.concat(chunks, size);
}

export class ImagingController {
  constructor({ imagingService, events }) {
    this.imagingService = imagingService;
    this.events = events;
  }

  findAll = async (req, res) => {
    res.json(await this.imagingService.findAll(req.validated.query));
  };

  // Streams one series as raw int16 Hounsfield units for the MediLink viewer.
  volume = async (req, res) => {
    const { meta, body } = await this.imagingService.volume(req.user, req.validated.params.id);
    res.set({ 'Content-Type': 'application/octet-stream', 'X-Volume-Meta': JSON.stringify(meta), 'Cache-Control': 'private, max-age=300' });
    res.send(body);
  };

  removeStudy = async (req, res) => {
    const removed = await this.imagingService.removeStudy(req.validated.params.id);
    audit(this.events, req, 'DELETE', 'imaging_study', removed.id);
    res.json(removed);
  };

  removeAnnotation = async (req, res) => {
    await this.imagingService.removeAnnotation(req.user, req.validated.params.id);
    audit(this.events, req, 'DELETE', 'annotation', req.validated.params.id);
    res.status(204).end();
  };

  findOne = async (req, res) => {
    res.json(await this.imagingService.findOne(req.user, req.validated.params.id));
  };

  pacsStatus = async (_req, res) => {
    res.json(await this.imagingService.pacsStatus());
  };

  uploadInstance = async (req, res) => {
    const buffer = await readDicomBody(req);
    const itemId = req.validated.params.itemId;
    const expectedStudyUid = String(req.headers['x-expected-study-uid'] ?? '').trim() || null;
    const uploaded = await this.imagingService.uploadInstance(req.user, itemId, buffer, expectedStudyUid);
    audit(this.events, req, 'CREATE', 'pacs_dicom_instance', null);
    res.status(201).json(uploaded);
  };

  finalizeUpload = async (req, res) => {
    const { itemId } = req.validated.params;
    const study = await this.imagingService.finalizeUpload(req.user, itemId, req.validated.body.orthancStudyId);
    audit(this.events, req, 'CREATE', 'imaging_study', study.id);
    res.status(201).json(study);
  };

  reanalyze = async (req, res) => {
    res.json(await this.imagingService.reanalyze(req.user, req.validated.params.id));
  };

  upsertReport = async (req, res) => {
    const { id } = req.validated.params;
    const study = await this.imagingService.upsertReport(req.user, id, req.validated.body);
    audit(this.events, req, 'UPDATE', 'radiology_report', study.report?.id ?? null);
    res.json(study);
  };

  addAnnotation = async (req, res) => {
    const { id } = req.validated.params;
    const annotation = await this.imagingService.addAnnotation(req.user, id, req.validated.body);
    audit(this.events, req, 'CREATE', 'annotation', annotation.id);
    res.status(201).json(annotation);
  };
}
