import { z } from 'zod';

// Environment variables are validated once at startup, so a missing secret
// fails fast instead of surfacing as a confusing runtime error later.
const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().startsWith('mysql://'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  ORTHANC_URL: z.string().url().default('http://localhost:8042'),
  ORTHANC_USERNAME: z.string().optional().default(''),
  ORTHANC_PASSWORD: z.string().optional().default(''),
  CDSS_URL: z.string().url().optional().default('http://localhost:8000'),
  CDSS_API_KEY: z.string().min(16, 'CDSS_API_KEY must be at least 16 characters'),
  // HL7 link to the hospital EMR (MLLP over TCP). 'local' acknowledges without sending.
  HL7_TRANSPORT: z.enum(['mllp', 'local']).default('mllp'),
  EMR_HL7_HOST: z.string().default('localhost'),
  EMR_HL7_PORT: z.coerce.number().int().positive().default(2575),
  // MLLP over TLS: CA that signed the EMR certificate, plus MediLink's own client certificate (mutual TLS).
  EMR_HL7_TLS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  EMR_HL7_TLS_CA: z.string().optional(),
  EMR_HL7_TLS_CERT: z.string().optional(),
  EMR_HL7_TLS_KEY: z.string().optional(),
  DEMO_MODE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const config = parsed.data;
