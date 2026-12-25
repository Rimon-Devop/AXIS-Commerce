import { z } from 'zod';
import {
  ERROR_CATEGORIES,
  IMPORT_FIELDS,
  JOB_STATES,
  JOB_TYPES,
  REQUIRED_IMPORT_FIELDS,
} from '@axis/commerce-domain';
import { JOB_FILTERS, SHOP_ANSWERS, SHOP_SCENARIOS, SYNC_INTERVALS } from './choices';
import { count, currency, cursor, day, instant, minor, pageLimit, slug, version } from './common';

const state = z.enum(['active', 'paused']);
const category = z.enum(ERROR_CATEGORIES);
const problem = z.object({ category, message: z.string(), at: instant });

// Integrations
const integrationRow = {
  id: z.string(),
  version,
  name: z.string(),
  store: z.object({ slug, name: z.string() }),
  state,
  /** No real shop can be connected in this version. */
  mode: z.literal('simulated'),
  answer: z.enum(SHOP_ANSWERS),
  everyMinutes: z.literal([...SYNC_INTERVALS]),
  lastSyncAt: instant.nullable(),
  /** No sync for over a day. */
  stale: z.boolean(),
  lastEventAt: instant.nullable(),
  /** Null once a sync has worked again. */
  problem: problem.nullable(),
  orders: count,
  /** Jobs that wait, run or will be tried again. */
  waiting: count,
  /** Jobs that stopped and need a person. */
  stopped: count,
};
export const integrationsSchema = z.object({
  items: z.array(z.object(integrationRow)),
  /** Ways into a native store that need no connection. */
  native: z.array(
    z.object({
      store: z.object({ slug, name: z.string() }),
      shopOpen: z.boolean(),
      shopOrders: count,
      importedOrders: count,
    }),
  ),
});
export type Integrations = z.infer<typeof integrationsSchema>;

const syncRun = z.object({
  id: z.string(),
  jobId: z.string(),
  state: z.enum(['running', 'succeeded', 'failed']),
  startedBy: z.string(),
  startedAt: instant,
  endedAt: instant.nullable(),
  pages: count,
  /** Orders the shop listed. */
  seen: count,
  created: count,
  updated: count,
  unchanged: count,
  rejected: count,
  issues: z.array(z.string()),
});
export const INBOX_OUTCOMES = [
  'waiting',
  'created',
  'updated',
  'unchanged',
  'stale',
  'failed',
] as const;
const inboxItem = z.object({
  id: z.string(),
  jobId: z.string().nullable(),
  topic: z.string(),
  deliveryId: z.string(),
  receivedAt: instant,
  /** Further copies with the same delivery ID, which were not processed. */
  repeats: count,
  outcome: z.enum(INBOX_OUTCOMES),
  order: z.string().nullable(),
});
export const integrationSchema = z.object({
  ...integrationRow,
  webhookPath: z.string(),
  runs: z.array(syncRun),
  inbox: z.array(inboxItem),
});
export type Integration = z.infer<typeof integrationSchema>;
export type SyncRun = Integration['runs'][number];
export type InboxItem = Integration['inbox'][number];

export const updateIntegrationInput = z.strictObject({
  version,
  state,
  answer: z.enum(SHOP_ANSWERS),
  everyMinutes: z.literal([...SYNC_INTERVALS]),
});
export type UpdateIntegration = z.infer<typeof updateIntegrationInput>;
export const testResultSchema = z.object({ ok: z.boolean(), message: z.string() });
export type TestResult = z.infer<typeof testResultSchema>;
/** Refused when the settings changed since the person saw them. */
export const runInput = z.strictObject({ version });
export const syncStartedSchema = z.object({ jobId: z.string() });
export type SyncStarted = z.infer<typeof syncStartedSchema>;
export const scenarioInput = z.strictObject({ scenario: z.enum(SHOP_SCENARIOS) });
/** What the webhook address answered to each delivery, in the order they were sent. */
export const scenarioResultSchema = z.object({
  order: z.string(),
  answers: z.array(z.object({ status: z.int(), result: z.string() })),
});
export type ScenarioResult = z.infer<typeof scenarioResultSchema>;

/** The answer another shop gets. It says nothing about the workspace. */
export const webhookAnswerSchema = z.object({
  result: z.enum(['accepted', 'duplicate', 'ignored', 'pong']),
});
export type WebhookAnswer = z.infer<typeof webhookAnswerSchema>;

// Activity
export const jobsQuery = z.strictObject({
  show: z.enum(JOB_FILTERS).optional(),
  type: z.enum(JOB_TYPES).optional(),
  integration: z
    .string()
    .regex(/^[0-9a-f]{24}$/)
    .optional(),
  limit: pageLimit,
  cursor,
});
export type JobsQuery = z.infer<typeof jobsQuery>;
const jobRow = {
  id: z.string(),
  type: z.enum(JOB_TYPES),
  title: z.string(),
  state: z.enum(JOB_STATES),
  at: instant,
  tries: count,
  /** What came of it, or what went wrong last. */
  result: z.string().nullable(),
  nextInSeconds: count.nullable(),
};
export const jobsSchema = z.object({
  items: z.array(z.object(jobRow)),
  nextCursor: z.string().nullable(),
  counts: z.object({ attention: count, waiting: count, done: count }),
  /** Null when no worker was seen in the last day. */
  worker: z.object({ seenSecondsAgo: count, running: z.boolean() }).nullable(),
});
export type Jobs = z.infer<typeof jobsSchema>;
export type JobRow = Jobs['items'][number];
export const jobSchema = z.object({
  ...jobRow,
  correlationId: z.string(),
  attempts: z.array(
    z.object({
      at: instant,
      ok: z.boolean().nullable(),
      /** Null while it runs or when the worker stopped in the middle. */
      ms: count.nullable(),
      category: category.nullable(),
      message: z.string().nullable(),
    }),
  ),
  /** Tries it may use before it stops. */
  limit: count,
  canRetry: z.boolean(),
  /** Stopped for good without another try. */
  canClose: z.boolean(),
  link: z
    .object({
      kind: z.enum(['integration', 'import', 'inventory', 'summary']),
      id: z.string(),
      store: slug.nullable(),
    })
    .nullable(),
  /** What was received, without names or addresses of people. */
  content: z.unknown(),
});
export type Job = z.infer<typeof jobSchema>;
/** The number of tries the person saw, so a double click adds one try. */
export const retryJobInput = z.strictObject({ tries: count });
export const readInput = z.strictObject({ read: z.literal(true) });

// Notifications
export const notificationsSchema = z.object({
  unread: count,
  items: z.array(
    z.object({
      id: z.string(),
      severity: z.enum(['critical', 'warning', 'info']),
      title: z.string(),
      body: z.string(),
      at: instant,
      read: z.boolean(),
      target: z.object({ kind: z.enum(['job', 'inventory', 'summary']), id: z.string() }),
      store: slug.nullable(),
    }),
  ),
});
export type Notifications = z.infer<typeof notificationsSchema>;
export type NotificationItem = Notifications['items'][number];

// Automations
export const automationsSchema = z.object({
  version,
  lowStock: z.boolean(),
  dailySummary: z.boolean(),
  summaries: z.array(
    z.object({
      id: z.string(),
      day,
      at: instant,
      stores: z.array(
        z.object({
          name: z.string(),
          currency,
          orderCount: count,
          netSalesMinor: minor,
          open: count,
          late: count,
          low: count,
          out: count,
        }),
      ),
      stoppedJobs: count,
    }),
  ),
});
export type Automations = z.infer<typeof automationsSchema>;
export type DailySummary = Automations['summaries'][number];
export const updateAutomationsInput = z.strictObject({
  version,
  lowStock: z.boolean(),
  dailySummary: z.boolean(),
});
export type UpdateAutomations = z.infer<typeof updateAutomationsInput>;

// CSV import
export const uploadQuery = z.strictObject({
  store: slug,
  name: z.string().trim().min(1).max(120),
});
export const importsQuery = z.strictObject({ store: slug });
const column = z.int().nonnegative().max(200);
export const mappingInput = z
  .strictObject({
    version,
    mapping: z.partialRecord(z.enum(IMPORT_FIELDS), column),
  })
  .superRefine(({ mapping }, context) => {
    for (const field of REQUIRED_IMPORT_FIELDS) {
      if (mapping[field] === undefined) {
        context.addIssue({ code: 'custom', path: ['mapping', field], message: 'Choose a column.' });
      }
    }
    const used = Object.values(mapping);
    if (new Set(used).size !== used.length) {
      context.addIssue({ code: 'custom', path: ['mapping'], message: 'Use each column once.' });
    }
  });
export type MappingInput = z.infer<typeof mappingInput>;
export const IMPORT_STATES = ['uploaded', 'checked', 'running', 'done', 'failed'] as const;
const importRow = {
  id: z.string(),
  version,
  file: z.string(),
  state: z.enum(IMPORT_STATES),
  rows: count,
  startedBy: z.string(),
  at: instant,
  created: count,
  /** Already imported earlier. */
  skipped: count,
  failed: count,
};
export const importsSchema = z.object({ items: z.array(z.object(importRow)) });
export type Imports = z.infer<typeof importsSchema>;
export const importSchema = z.object({
  ...importRow,
  store: z.object({ slug, name: z.string() }),
  jobId: z.string().nullable(),
  headers: z.array(z.string()),
  /** The first rows, so the columns can be recognised. */
  sample: z.array(z.array(z.string())),
  mapping: z.partialRecord(z.enum(IMPORT_FIELDS), column),
  /** Null until the columns are confirmed. Nothing is saved by a check. */
  check: z
    .object({
      ready: count,
      known: count,
      refused: count,
      currency,
      totalMinor: minor,
    })
    .nullable(),
  problems: z.array(z.object({ line: count, order: z.string(), message: z.string() })),
  /** The list above stops at 100. */
  problemCount: count,
});
export type Import = z.infer<typeof importSchema>;
export const commitImportInput = z.strictObject({ version });
