import { z } from 'zod';

export const dashboardQueryDto = z.object({
  days: z.coerce.number().int().min(7).max(90).default(14),
});

// Analytics for a date range (inclusive). Defaults to the last 90 days.
export const analyticsQueryDto = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .transform(({ from, to }) => {
    const end = to ?? new Date();
    const start = from ?? new Date(end.getTime() - 89 * 86_400_000);
    return { from: new Date(start.setHours(0, 0, 0, 0)), to: new Date(new Date(end).setHours(23, 59, 59, 999)) };
  })
  .refine(({ from, to }) => from <= to, { message: '"from" must be before "to"' });
