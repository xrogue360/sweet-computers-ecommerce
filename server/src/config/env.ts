import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().optional(),
  APP_URL: z.string().url().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  TRUST_PROXY: bool,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  PAYSTACK_PUBLIC_KEY: z.string().optional().default(''),
  PAYSTACK_SECRET_KEY: z.string().optional().default(''),
  PAYSTACK_WEBHOOK_SECRET: z.string().optional().default(''),

  /** Resend API key (recommended email provider). Takes precedence over SMTP. */
  RESEND_API_KEY: z.string().optional().default(''),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  MAIL_FROM: z.string().optional().default(''),
  ADMIN_ALERT_EMAIL: z.string().optional().default(''),

  CLOUDINARY_CLOUD_NAME: z.string().optional().default(''),
  CLOUDINARY_API_KEY: z.string().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().optional().default(''),

  /** Folder for uploaded images (defaults to ./uploads in the app folder). */
  UPLOAD_DIR: z.string().optional().default(''),

  /** Override where the built React app lives (defaults to ../../client/dist relative to the bundle). */
  CLIENT_DIST: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

function load(): Env {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    // Fail fast with a readable message (shows up in the cPanel Node.js app log).
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production') {
    if (!env.APP_URL.startsWith('https://')) {
      throw new Error('APP_URL must use https:// in production (secure cookies and Paystack webhooks need HTTPS).');
    }
    if (/CHANGE_ME/i.test(env.SESSION_SECRET)) throw new Error('SESSION_SECRET still has the example value.');
  }
  if (env.RESEND_API_KEY && !/@/.test(env.MAIL_FROM)) {
    throw new Error('MAIL_FROM must be set (e.g. "Sweet Computers <no-reply@info.sweetcomputersandcommunication.com>") when RESEND_API_KEY is used.');
  }
  return env;
}

export const env = load();
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';

/** Payment mode is derived from the configured key — never faked. */
export function paystackMode(): 'live' | 'test' | 'unconfigured' {
  if (!env.PAYSTACK_SECRET_KEY) return 'unconfigured';
  return env.PAYSTACK_SECRET_KEY.startsWith('sk_live_') ? 'live' : 'test';
}
