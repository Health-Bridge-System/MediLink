import { audit } from '../../common/utils/audit.js';

export class DicomController {
  constructor({ dicomService, events }) {
    this.dicomService = dicomService;
    this.events = events;
  }

  health = async (_req, res) => {
    res.json(await this.dicomService.health());
  };

  listSeries = async (req, res) => {
    res.json(await this.dicomService.listSeries(req.user, req.validated.params.id));
  };

  instanceFile = async (req, res) => {
    const file = await this.dicomService.instanceFile(req.user, req.validated.params.instanceId);
    res.set({ 'Content-Type': 'application/dicom', 'Cache-Control': 'private, max-age=3600' }).send(file);
  };

  upload = async (req, res) => {
    res.status(201).json(await this.dicomService.upload(req.user, req.validated.params.id, req.body));
  };

  attach = async (req, res) => {
    const { id } = req.validated.params;
    const out = await this.dicomService.attach(req.user, id, req.validated.body.orthancStudyIds);
    audit(this.events, req, 'UPDATE', 'imaging_study', id);
    res.json(out);
  };

  sync = async (req, res) => {
    res.json(await this.dicomService.sync(req.user, req.validated.params.id));
  };

  generateDemo = async (req, res) => {
    const { id } = req.validated.params;
    const out = await this.dicomService.generateDemo(req.user, id);
    audit(this.events, req, 'UPDATE', 'imaging_study', id);
    res.status(201).json(out);
  };

  analysis = async (req, res) => {
    res.json(await this.dicomService.analysis(req.user, req.validated.params.id));
  };

  heatmap = async (req, res) => {
    const png = await this.dicomService.heatmap(req.validated.params.name);
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' }).send(png);
  };

  patientStudies = async (req, res) => {
    res.json(await this.dicomService.patientStudies(req.user, req.validated.params.patientId));
  };
}
