import { z } from 'zod';

const flag = z.enum(['true', 'false']).transform((value) => value === 'true');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
    APP_ORIGIN: z.url().transform((value) => new URL(value).origin),
    MONGODB_URI: z.string().startsWith('mongodb'),
    SESSION_SECRET: z.string().min(32, 'must have at least 32 characters'),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    DEMO_MODE: flag.default(false),
    DEMO_SESSION_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),
    /** Private demo copies at one time. Visitors beyond that share a read-only workspace. */
    DEMO_MAX_COPIES: z.coerce.number().int().min(0).max(500).default(40),
    /** Background jobs one worker process runs at the same time. */
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(4),
    INTEGRATION_MODE: z.literal('simulated').default('simulated'),
    // No live provider exists yet, so the only accepted value is false.
    ALLOW_LIVE_PROVIDER_ACTIONS: z.literal('false').default('false'),
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.APP_ORIGIN.startsWith('https://'), {
    path: ['APP_ORIGIN'],
    message: 'must use https in production',
  });

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (result.success) return result.data;
  // Names and reasons only. Values may be secrets.
  const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid environment:\n${problems.join('\n')}`);
}
