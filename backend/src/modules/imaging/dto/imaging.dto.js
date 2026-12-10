import { z } from 'zod';

export const itemIdParam = z.object({ itemId: z.coerce.number().int().positive() });

export const queryStudiesDto = z.object({ patientId: z.coerce.number().int().positive().optional() });

export const finalizeStudyDto = z.object({
  orthancStudyId: z.string().trim().min(1).max(128),
});

export const upsertReportDto = z
  .object({
    findings: z.string().trim().max(5000).optional(),
    impression: z.string().trim().max(2000).optional(),
    status: z.enum(['DRAFT', 'FINAL']).default('DRAFT'),
  })
  .refine((r) => r.status === 'DRAFT' || (r.findings && r.impression), {
    message: 'Findings and impression are required to sign a final report',
    path: ['impression'],
  });

const point = z.object({ x: z.number(), y: z.number() });

export const createAnnotationDto = z.object({
  instanceUid: z.string().max(128).optional(),
  type: z.enum(['LENGTH', 'ANGLE', 'ROI', 'ARROW', 'TEXT']),
  geometry: z.object({
    points: z.array(point).min(1).max(50),
    value: z.number().optional(),
    slice: z.number().int().min(0).optional(),
    plane: z.enum(['axial', 'coronal', 'sagittal']).optional(),
    unit: z.enum(['mm', 'deg', 'mm2', 'HU', 'cm2']).optional(),
  }),
  note: z.string().trim().max(1000).optional(),
});
