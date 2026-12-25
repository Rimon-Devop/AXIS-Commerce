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
    /** Keeps one demo copy ready, for a host where making one takes long. */
    DEMO_SPARE_COPY: flag.default(false),
    /** Runs the worker inside the API process, for a host with room for one program. */
    RUN_WORKER: flag.default(false),
    /** Fills a new, empty database with the demo data at the start. Needs DEMO_MODE. */
    SEED_WHEN_EMPTY: flag.default(false),
    /** Background jobs one worker process runs at the same time. */
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(4),
    INTEGRATION_MODE: z.literal('simulated').default('simulated'),
    // No live provider exists yet, so the only accepted value is false.
    ALLOW_LIVE_PROVIDER_ACTIONS: z.literal('false').default('false'),
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.APP_ORIGIN.startsWith('https://'), {
    path: ['APP_ORIGIN'],
    message: 'must use https in production',
  })
  .refine((env) => env.DEMO_MODE || !env.SEED_WHEN_EMPTY, {
    path: ['SEED_WHEN_EMPTY'],
    message: 'needs DEMO_MODE=true',
  });

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Render tells a service its own address under this name.
  const result = schema.safeParse({
    ...env,
    APP_ORIGIN: env.APP_ORIGIN || env.RENDER_EXTERNAL_URL,
  });
  if (result.success) return result.data;
  // Names and reasons only. Values may be secrets.
  const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid environment:\n${problems.join('\n')}`);
}
