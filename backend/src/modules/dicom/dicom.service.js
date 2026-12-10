import { BadRequestException, ConflictException, HttpException, NotFoundException } from '../../common/exceptions/http.exception.js';
import { assertPatientAccess } from '../../common/guards/roles.guard.js';
import { EVENTS } from '../../core/events.js';
import { PacsUnavailableError } from './orthanc.client.js';

const studyInclude = {
  series: { orderBy: { id: 'asc' } },
  item: { include: { service: true, order: { include: { patient: { select: { id: true, fullName: true, gender: true } } } } } },
};

const mrn = (patientId) => `ML-${String(patientId).padStart(5, '0')}`;
// DICOM person name: Family^Given
const dicomName = (fullName) => {
  const parts = fullName.trim().split(/\s+/);
  return parts.length > 1 ? `${parts.at(-1)}^${parts.slice(0, -1).join(' ')}`.toUpperCase() : fullName.toUpperCase();
};
const dicomSex = (gender) => ({ MALE: 'M', FEMALE: 'F' })[gender] ?? 'O';

class ServiceUnavailable extends HttpException {
  constructor(message) {
    super(503, message);
  }
}

// Bridges MediLink imaging studies and the PACS: lists series and streams
// DICOM files to the viewer (with the same patient-access rules as the rest of
// the API), takes uploads, and keeps imaging_series in step with the PACS.
export class DicomService {
  constructor({ prisma, events, orthanc, cdssUrl }) {
    this.prisma = prisma;
    this.events = events;
    this.orthanc = orthanc;
    this.cdssUrl = cdssUrl?.replace(/\/$/, '') ?? '';
    // Orthanc instance id -> MediLink patient id, so streaming hundreds of
    // slices does not repeat the access lookup for each one.
    this.instanceOwner = new Map();
  }

  async #pacs(fn) {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof PacsUnavailableError) throw new ServiceUnavailable('The PACS (Orthanc) is not reachable. Start it with docker-compose.imaging.yml.');
      throw err;
    }
  }

  async #cdss(path, init) {
    if (!this.cdssUrl) throw new ServiceUnavailable('CDSS_URL is not set, so the CDSS service cannot be reached.');
    try {
      return await fetch(this.cdssUrl + path, { ...init, signal: AbortSignal.timeout(300_000) });
    } catch (err) {
      throw new ServiceUnavailable(`The CDSS service is not reachable: ${err.message}`);
    }
  }

  #remember(instanceIds, patientId) {
    if (this.instanceOwner.size > 50_000) this.instanceOwner.clear();
    for (const id of instanceIds) this.instanceOwner.set(id, patientId);
  }

  async study(user, studyId) {
    const study = await this.prisma.imagingStudy.findUnique({ where: { id: studyId }, include: studyInclude });
    if (!study) throw new NotFoundException('Imaging study not found');
    assertPatientAccess(user, study.item.order.patientId);
    return study;
  }

  async health() {
    const pacs = await this.orthanc.system().then(() => 'up', () => 'down');
    let cdss = 'not configured';
    if (this.cdssUrl) {
      cdss = await fetch(`${this.cdssUrl}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => (r.ok ? 'up' : 'down'), () => 'down');
    }
    return { pacs, cdss };
  }

  /** Series of a study as stored in the PACS, with the Orthanc instance ids the viewer downloads. */
  async listSeries(user, studyId) {
    const study = await this.study(user, studyId);
    let orthancStudyId;
    try {
      orthancStudyId = await this.orthanc.findStudy(study.dicomStudyUid);
    } catch (err) {
      if (err instanceof PacsUnavailableError) return { available: false, pacs: 'down', series: [] };
      throw err;
    }
    if (!orthancStudyId) return { available: false, pacs: 'up', series: [] };

    const series = (await this.#pacs(() => this.orthanc.seriesOfStudy(orthancStudyId))) ?? [];
    const byUid = new Map(study.series.map((s) => [s.seriesUid, s]));
    const out = series
      .map((s) => {
        const tags = s.MainDicomTags ?? {};
        this.#remember(s.Instances, study.item.order.patientId);
        return {
          orthancId: s.ID,
          seriesUid: tags.SeriesInstanceUID,
          seriesNumber: Number(tags.SeriesNumber ?? 0),
          modality: tags.Modality ?? null,
          bodyPart: tags.BodyPartExamined ?? null,
          description: tags.SeriesDescription ?? '',
          instances: s.Instances,
          medilinkSeriesId: byUid.get(tags.SeriesInstanceUID)?.id ?? null,
        };
      })
      .sort((a, b) => a.seriesNumber - b.seriesNumber);
    return { available: out.length > 0, pacs: 'up', orthancStudyId, series: out };
  }

  async instanceFile(user, instanceId) {
    let patientId = this.instanceOwner.get(instanceId);
    if (patientId === undefined) {
      const parent = await this.#pacs(() => this.orthanc.parentStudyOfInstance(instanceId));
      const uid = parent?.MainDicomTags?.StudyInstanceUID;
      const study = uid && (await this.prisma.imagingStudy.findUnique({ where: { dicomStudyUid: uid }, include: { item: { include: { order: true } } } }));
      // Files that do not belong to a MediLink study are never served.
      if (!study) throw new NotFoundException('Image not found');
      patientId = study.item.order.patientId;
      this.#remember([instanceId], patientId);
    }
    assertPatientAccess(user, patientId);
    const file = await this.#pacs(() => this.orthanc.instanceFile(instanceId));
    if (!file) throw new NotFoundException('Image not found');
    return file;
  }

  /** Stores one uploaded DICOM file in the PACS (it is linked to the study by attach()). */
  async upload(user, studyId, buffer) {
    await this.study(user, studyId);
    if (!Buffer.isBuffer(buffer) || buffer.length < 132 || buffer.toString('latin1', 128, 132) !== 'DICM') {
      throw new BadRequestException('This is not a DICOM file (missing the DICM header)');
    }
    const stored = await this.#pacs(() => this.orthanc.upload(buffer));
    return { instanceId: stored.ID, orthancStudyId: stored.ParentStudy, status: stored.Status };
  }

  /**
   * Links uploaded PACS studies to the MediLink study: their StudyInstanceUID and
   * patient identifiers are rewritten to MediLink's, then imaging_series is synced
   * and the CDSS analyses the images.
   */
  async attach(user, studyId, orthancStudyIds) {
    const study = await this.study(user, studyId);
    const patient = study.item.order.patient;
    for (const id of new Set(orthancStudyIds)) {
      const pacsStudy = await this.#pacs(() => this.orthanc.study(id));
      if (!pacsStudy) throw new NotFoundException(`PACS study ${id} not found`);
      const tags = pacsStudy.MainDicomTags ?? {};
      const patientTags = pacsStudy.PatientMainDicomTags ?? {};
      if (tags.StudyInstanceUID === study.dicomStudyUid && patientTags.PatientID === mrn(patient.id)) continue;
      const owner = await this.prisma.imagingStudy.findUnique({ where: { dicomStudyUid: tags.StudyInstanceUID ?? '' } });
      if (owner && owner.id !== study.id) throw new ConflictException(`These images already belong to study #${owner.id}`);
      await this.#pacs(() =>
        this.orthanc.modifyStudy(id, {
          StudyInstanceUID: study.dicomStudyUid,
          PatientID: mrn(patient.id),
          PatientName: dicomName(patient.fullName),
          PatientSex: dicomSex(patient.gender),
        }),
      );
    }
    return this.sync(user, studyId);
  }

  /** Copies the PACS series into imaging_series and asks the CDSS to analyse the study. */
  async sync(user, studyId) {
    const study = await this.study(user, studyId);
    const listing = await this.listSeries(user, studyId);
    if (!listing.available) throw new BadRequestException('The PACS has no images for this study yet');

    for (const s of listing.series) {
      const data = {
        modality: s.modality?.slice(0, 10) ?? null,
        bodyPart: s.bodyPart?.slice(0, 50) ?? null,
        description: s.description?.slice(0, 255) || null,
        numInstances: s.instances.length,
        storagePath: `orthanc://series/${s.orthancId}`,
      };
      const existing = await this.prisma.imagingSeries.findUnique({ where: { seriesUid: s.seriesUid } });
      if (existing && existing.studyId !== study.id) continue;
      if (existing) await this.prisma.imagingSeries.update({ where: { id: existing.id }, data });
      else await this.prisma.imagingSeries.create({ data: { ...data, studyId: study.id, seriesUid: s.seriesUid } });
    }
    await this.prisma.imagingStudy.update({ where: { id: study.id }, data: { imagePath: `orthanc://studies/${listing.orthancStudyId}` } });

    // Same event the imaging module publishes; the CDSS module runs the model on it.
    const fresh = await this.study(user, studyId);
    await this.events.emit(EVENTS.IMAGING_STUDY_STORED, { study: fresh, modality: fresh.item.service.modality ?? 'CR' });
    return this.listSeries(user, studyId);
  }

  /** Asks the CDSS service to synthesise test images with this study's UIDs (no patient data). */
  async generateDemo(user, studyId) {
    const study = await this.study(user, studyId);
    const existing = await this.#pacs(() => this.orthanc.findStudy(study.dicomStudyUid));
    if (existing) throw new ConflictException('This study already has images in the PACS');
    if (!study.series.length) throw new BadRequestException('The study has no series to generate');

    const patient = study.item.order.patient;
    const res = await this.#cdss('/demo/studies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        study_uid: study.dicomStudyUid,
        patient: { id: mrn(patient.id), name: dicomName(patient.fullName), sex: dicomSex(patient.gender), accession: String(study.id) },
        series: study.series.map((s) => ({
          series_uid: s.seriesUid,
          modality: s.modality ?? study.item.service.modality ?? 'CR',
          body_part: s.bodyPart,
          description: s.description,
          num_instances: s.numInstances ?? 1,
        })),
      }),
    });
    if (!res.ok) throw new HttpException(502, `CDSS service could not generate images (${res.status})`);
    return this.sync(user, studyId);
  }

  /** Full CDSS output (measurements, findings placed on slices, guidance) for the viewer. */
  async analysis(user, studyId) {
    const study = await this.study(user, studyId);
    if (!this.cdssUrl) return null;
    const res = await this.#cdss(`/analyses/${encodeURIComponent(study.dicomStudyUid)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new HttpException(502, `CDSS service error (${res.status})`);
    return res.json();
  }

  async heatmap(name) {
    const res = await this.#cdss(`/heatmaps/${encodeURIComponent(name)}`);
    if (res.status === 404) throw new NotFoundException('Heat map not found');
    if (!res.ok) throw new HttpException(502, `CDSS service error (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }

  /** Imaging studies of one patient, for side-by-side comparison. */
  async patientStudies(user, patientId) {
    assertPatientAccess(user, patientId);
    const studies = await this.prisma.imagingStudy.findMany({
      where: { item: { order: { patientId } } },
      orderBy: { performedAt: 'desc' },
      include: { series: { orderBy: { id: 'asc' } }, item: { include: { service: { select: { name: true, modality: true } } } } },
      take: 50,
    });
    return studies.map((s) => ({
      id: s.id,
      dicomStudyUid: s.dicomStudyUid,
      performedAt: s.performedAt,
      service: s.item.service.name,
      modality: s.item.service.modality,
      series: s.series.map(({ id, seriesUid, modality, bodyPart, description, numInstances }) => ({ id, seriesUid, modality, bodyPart, description, numInstances })),
    }));
  }
}
