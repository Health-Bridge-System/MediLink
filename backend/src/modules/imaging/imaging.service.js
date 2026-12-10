import { BadRequestException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '../../common/exceptions/http.exception.js';
import { assertPatientAccess } from '../../common/guards/roles.guard.js';
import { EVENTS } from '../../core/events.js';
import { fetchVolume } from '../cdss/cdss.client.js';

const staffName = { select: { id: true, fullName: true } };

const studyInclude = {
  series: { include: { annotations: { include: { staff: staffName }, orderBy: { createdAt: 'asc' } } } },
  report: { include: { radiologist: staffName } },
  cdssResults: { include: { reviewer: staffName }, orderBy: { createdAt: 'desc' } },
  item: {
    include: {
      service: true,
      order: { include: { patient: { select: { id: true, fullName: true, gender: true, birthDate: true } }, doctor: staffName } },
    },
  },
};

function dicomPerformedAt(tags = {}) {
  const date = String(tags.StudyDate ?? '');
  const time = String(tags.StudyTime ?? '000000');
  if (!/^\d{8}$/.test(date)) return new Date();
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(4, 6)) - 1;
  const day = Number(date.slice(6, 8));
  const digits = time.split('.')[0].padEnd(6, '0');
  const hour = Number(digits.slice(0, 2));
  const minute = Number(digits.slice(2, 4));
  const second = Number(digits.slice(4, 6));
  return new Date(Date.UTC(year, month, day, hour, minute, second));
}

export class ImagingService {
  constructor({ prisma, events, pacsClient, cdssUrl, demoMode = false }) {
    this.prisma = prisma;
    // Demo mode: the same test files may be uploaded to several orders; each gets its own copy.
    this.demoMode = demoMode;
    this.cdssUrl = cdssUrl;
    this.events = events;
    this.pacsClient = pacsClient;
  }

  findAll({ patientId } = {}) {
    return this.prisma.imagingStudy.findMany({
      where: patientId ? { item: { order: { patientId } } } : {},
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: studyInclude,
    });
  }

  async volume(user, seriesId) {
    const series = await this.prisma.imagingSeries.findUnique({ where: { id: seriesId }, include: { study: true } });
    if (!series) throw new NotFoundException('Series not found');
    await this.findOne(user, series.studyId); // applies the patient access check
    if (!series.study.imagePath?.startsWith('orthanc://')) {
      throw new BadRequestException('This series has no DICOM images in the PACS.');
    }
    try {
      return await fetchVolume({ studyUid: series.study.dicomStudyUid, seriesUid: series.seriesUid }, this.cdssUrl);
    } catch (error) {
      if (error.status === 404) {
        throw new NotFoundException('The images for this study are not in the PACS. Upload the DICOM files for this order to view them.');
      }
      throw new ServiceUnavailableException('The image service is not available. Start it with docker compose up -d.');
    }
  }

  // Admin-only clean-up: removes a study (wrong upload or demo record) from MediLink and
  // the PACS, then reopens its order item so the correct images can be uploaded.
  async removeStudy(id) {
    const study = await this.prisma.imagingStudy.findUnique({ where: { id }, include: { report: true, item: true } });
    if (!study) throw new NotFoundException('Imaging study not found');
    if (study.report?.status === 'FINAL') {
      throw new BadRequestException('This study has a signed report and is part of the medical record, so it cannot be removed.');
    }

    let pacs = 'not stored in the PACS';
    const orthancId = study.imagePath?.match(/^orthanc:\/\/studies\/(.+)$/)?.[1];
    if (orthancId) {
      try {
        pacs = (await this.pacsClient.deleteStudy(orthancId)) ? 'deleted from the PACS' : 'not found in the PACS';
      } catch (error) {
        throw new ServiceUnavailableException(`The PACS could not delete the images: ${error.message}`);
      }
    }

    await this.prisma.$transaction([
      this.prisma.imagingStudy.delete({ where: { id } }),
      this.prisma.orderItem.update({ where: { id: study.itemId }, data: { status: 'ORDERED', performedBy: null, completedAt: null } }),
    ]);
    await this.events.emit(EVENTS.ORDER_ITEM_CHANGED, { orderId: study.item.orderId });
    return { id, itemId: study.itemId, orderId: study.item.orderId, pacs };
  }

  async removeAnnotation(user, id) {
    const annotation = await this.prisma.annotation.findUnique({ where: { id } });
    if (!annotation) throw new NotFoundException('Annotation not found');
    if (annotation.staffId !== user.staffId) throw new ForbiddenException('Only the author can delete an annotation');
    await this.prisma.annotation.delete({ where: { id } });
  }

  async pacsStatus() {
    try {
      const system = await this.pacsClient.getSystem();
      return { connected: true, name: system.Name ?? 'Orthanc', version: system.Version ?? 'unknown' };
    } catch (error) {
      return { connected: false, message: error.message };
    }
  }

  async findOne(user, id) {
    const study = await this.prisma.imagingStudy.findUnique({ where: { id }, include: studyInclude });
    if (!study) throw new NotFoundException('Imaging study not found');
    assertPatientAccess(user, study.item.order.patientId);
    if (user.role === 'PATIENT') {
      if (study.report?.status !== 'FINAL') study.report = null;
      study.cdssResults = [];
    }
    return study;
  }

  // Receives one real DICOM file and stores it in Orthanc. The database link
  // is created only after all selected instances have been uploaded/finalized.
  async uploadInstance(user, itemId, buffer, expectedStudyUid = null) {
    const item = await this.prisma.orderItem.findUnique({
      where: { id: itemId },
      include: { service: true, imagingStudy: true },
    });
    if (!item) throw new NotFoundException('Order item not found');
    if (item.service.type !== 'RADIOLOGY') throw new BadRequestException('This is not an imaging test');
    if (item.status === 'CANCELLED') throw new BadRequestException('This test was cancelled');
    if (item.status === 'COMPLETED') throw new BadRequestException('This imaging test is already completed.');

    const uploaded = await this.pacsClient.uploadInstance(buffer);
    const pacsStudy = await this.pacsClient.getStudy(uploaded.orthancStudyId);
    const studyUid = pacsStudy.MainDicomTags?.StudyInstanceUID;
    if (!studyUid) throw new BadRequestException('The uploaded DICOM file has no StudyInstanceUID.');

    if (expectedStudyUid && expectedStudyUid !== studyUid) {
      throw new BadRequestException('The selected files contain more than one DICOM study. Upload one study at a time. The rejected file remains stored in PACS but is not linked to this order.');
    }
    if (item.imagingStudy && item.imagingStudy.dicomStudyUid !== studyUid) {
      throw new BadRequestException('This order already has a different DICOM study. Upload all instances from the same study.');
    }

    const linkedStudy = await this.prisma.imagingStudy.findUnique({ where: { dicomStudyUid: studyUid } });
    if (linkedStudy && linkedStudy.itemId !== itemId && !this.demoMode) {
      throw new BadRequestException('This DICOM study is already linked to another order. The PACS copy was not deleted.');
    }

    return {
      ...uploaded,
      dicomStudyUid: studyUid,
      studyDescription: pacsStudy.MainDicomTags?.StudyDescription ?? '',
    };
  }

  async finalizeUpload(user, itemId, orthancStudyId) {
    const item = await this.prisma.orderItem.findUnique({
      where: { id: itemId },
      include: {
        service: true,
        imagingStudy: true,
        order: { include: { patient: { select: { nationalId: true } } } },
      },
    });
    if (!item) throw new NotFoundException('Order item not found');
    if (item.service.type !== 'RADIOLOGY') throw new BadRequestException('This is not an imaging test');
    if (item.status === 'CANCELLED') throw new BadRequestException('This test was cancelled');
    if (item.status === 'COMPLETED') throw new BadRequestException('This imaging test is already completed.');

    let pacsStudy = await this.pacsClient.getStudy(orthancStudyId);
    let studyUid = pacsStudy.MainDicomTags?.StudyInstanceUID;
    if (!studyUid) throw new BadRequestException('PACS study metadata is missing StudyInstanceUID.');

    // Demo mode: files already used by another order get a fresh copy with new UIDs for this order.
    const usedElsewhere = await this.prisma.imagingStudy.findUnique({ where: { dicomStudyUid: studyUid } });
    if (this.demoMode && usedElsewhere && usedElsewhere.itemId !== itemId && !item.imagingStudy) {
      orthancStudyId = await this.pacsClient.copyStudyWithNewUids(orthancStudyId);
      pacsStudy = await this.pacsClient.getStudy(orthancStudyId);
      studyUid = pacsStudy.MainDicomTags?.StudyInstanceUID;
    }

    if (item.imagingStudy && item.imagingStudy.dicomStudyUid !== studyUid) {
      throw new BadRequestException('The uploaded DICOM study does not match the study already linked to this order.');
    }
    const linkedStudy = await this.prisma.imagingStudy.findUnique({ where: { dicomStudyUid: studyUid } });
    if (linkedStudy && linkedStudy.itemId !== itemId) {
      throw new BadRequestException('This DICOM study is already linked to another order.');
    }

    const seriesIds = pacsStudy.Series ?? [];
    if (!seriesIds.length) throw new BadRequestException('PACS has no DICOM series for this study.');

    const seriesData = await Promise.all(seriesIds.map(async (orthancSeriesId) => {
      const series = await this.pacsClient.getSeries(orthancSeriesId);
      const tags = series.MainDicomTags ?? {};
      const seriesUid = tags.SeriesInstanceUID;
      if (!seriesUid) throw new BadRequestException('A DICOM series is missing SeriesInstanceUID.');
      return {
        seriesUid,
        modality: tags.Modality ?? item.service.modality ?? 'OT',
        bodyPart: tags.BodyPartExamined ?? null,
        description: tags.SeriesDescription ?? `Series ${tags.SeriesNumber ?? ''}`.trim(),
        numInstances: Array.isArray(series.Instances) ? series.Instances.length : Number(tags.NumberOfSeriesRelatedInstances ?? 1),
        storagePath: `orthanc://series/${orthancSeriesId}`,
      };
    }));

    const saved = await this.prisma.$transaction(async (tx) => {
      const study = item.imagingStudy
        ? await tx.imagingStudy.update({
            where: { id: item.imagingStudy.id },
            data: {
              imagePath: `orthanc://studies/${orthancStudyId}`,
              performedAt: dicomPerformedAt(pacsStudy.MainDicomTags),
            },
          })
        : await tx.imagingStudy.create({
            data: {
              itemId,
              dicomStudyUid: studyUid,
              imagePath: `orthanc://studies/${orthancStudyId}`,
              performedAt: dicomPerformedAt(pacsStudy.MainDicomTags),
            },
          });

      for (const series of seriesData) {
        const existingSeries = await tx.imagingSeries.findUnique({ where: { seriesUid: series.seriesUid } });
        if (existingSeries && existingSeries.studyId !== study.id) {
          throw new BadRequestException('A DICOM series UID is already linked to another study.');
        }
        await tx.imagingSeries.upsert({
          where: { seriesUid: series.seriesUid },
          create: { studyId: study.id, ...series },
          update: { studyId: study.id, ...series },
        });
      }

      await tx.orderItem.update({
        where: { id: itemId },
        data: { status: 'IN_PROGRESS', performedBy: item.performedBy ?? user.staffId },
      });
      return study;
    });

    await this.events.emit(EVENTS.ORDER_ITEM_CHANGED, { orderId: item.orderId });
    const fullStudy = await this.findOne(user, saved.id);
    await this.events.emit(EVENTS.IMAGING_STUDY_STORED, {
      study: fullStudy,
      modality: item.service.modality ?? seriesData[0]?.modality ?? 'OT',
      expectedPatientId: item.order.patient.nationalId,
    });
    return this.findOne(user, saved.id);
  }

  async reanalyze(user, id) {
    const study = await this.findOne(user, id);
    if (!study.imagePath?.startsWith('orthanc://studies/')) {
      throw new BadRequestException('This record has no real PACS study. Upload DICOM instances first.');
    }
    const item = await this.prisma.orderItem.findUnique({
      where: { id: study.itemId },
      include: { order: { include: { patient: { select: { nationalId: true } } } } },
    });
    await this.events.emit(EVENTS.IMAGING_STUDY_STORED, {
      study,
      modality: study.item.service.modality ?? 'OT',
      expectedPatientId: item?.order?.patient?.nationalId ?? null,
    });
    return this.findOne(user, id);
  }

  async upsertReport(user, studyId, { findings, impression, status }) {
    const study = await this.findOne(user, studyId);
    if (study.report?.status === 'FINAL') throw new BadRequestException('This report is already signed and can no longer be edited');

    const signing = status === 'FINAL';
    const data = { findings, impression, status, radiologistId: user.staffId, signedAt: signing ? new Date() : null };

    const { report, item } = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.radiologyReport.upsert({ where: { studyId }, create: { studyId, ...data }, update: data });
      const updatedItem = signing
        ? await tx.orderItem.update({ where: { id: study.itemId }, data: { status: 'COMPLETED', completedAt: new Date() }, include: { service: true } })
        : null;
      return { report: saved, item: updatedItem };
    });

    if (signing) {
      const order = await this.prisma.order.findUnique({ where: { id: item.orderId }, include: { patient: true } });
      await this.events.emit(EVENTS.REPORT_SIGNED, { order, item, report });
      await this.events.emit(EVENTS.ORDER_ITEM_CHANGED, { orderId: item.orderId });
    }
    return this.findOne(user, studyId);
  }

  async addAnnotation(user, seriesId, dto) {
    const series = await this.prisma.imagingSeries.findUnique({ where: { id: seriesId } });
    if (!series) throw new NotFoundException('Series not found');
    return this.prisma.annotation.create({ data: { ...dto, seriesId, staffId: user.staffId }, include: { staff: staffName } });
  }
}
