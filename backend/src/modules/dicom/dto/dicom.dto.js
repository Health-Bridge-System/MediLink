import { z } from 'zod';

// Orthanc identifiers are SHA-1 hashes written as 5 groups of 8 hex digits.
export const orthancId = z.string().regex(/^[0-9a-f]{8}(-[0-9a-f]{8}){4}$/, 'Invalid PACS identifier');

export const instanceParam = z.object({ instanceId: orthancId });

export const attachDto = z.object({
  orthancStudyIds: z.array(orthancId).min(1).max(20),
});

export const heatmapParam = z.object({
  name: z.string().regex(/^[A-Za-z0-9_-]+\.png$/, 'Invalid file name'),
});

export const patientParam = z.object({ patientId: z.coerce.number().int().positive() });
