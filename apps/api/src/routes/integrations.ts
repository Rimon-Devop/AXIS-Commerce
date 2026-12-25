import {
  automationsSchema,
  commitImportInput,
  importSchema,
  importsQuery,
  importsSchema,
  integrationSchema,
  integrationsSchema,
  jobSchema,
  jobsQuery,
  jobsSchema,
  mappingInput,
  notificationsSchema,
  readInput,
  retryJobInput,
  runInput,
  scenarioInput,
  scenarioResultSchema,
  syncStartedSchema,
  testResultSchema,
  updateAutomationsInput,
  updateIntegrationInput,
  uploadQuery,
  webhookAnswerSchema,
} from '@axis/contracts';
import type { Config } from '../config';
import type { Api } from '../http/router';
import { closeJob, getJob, listJobs, retryJob } from '../services/activity';
import { getAutomations, updateAutomations } from '../services/automations';
import {
  checkImport,
  commitImport,
  getImport,
  listImports,
  uploadImport,
} from '../services/imports';
import {
  getIntegration,
  listIntegrations,
  syncNow,
  testIntegration,
  updateIntegration,
} from '../services/integrations';
import { listNotifications, markRead } from '../services/notifications';
import { runScenario } from '../services/shop-scenarios';
import { receiveWebhook } from '../services/webhooks';

/** Called by other shops. A signature takes the place of a session. */
export function registerWebhookRoutes(api: Api, config: Config): void {
  api.public(
    'post',
    '/webhooks/woocommerce/:ref',
    {
      summary: 'Receive a signed WooCommerce webhook',
      upload: 'application/json',
      response: webhookAnswerSchema,
    },
    ({ req }) =>
      receiveWebhook(
        config,
        String(req.params.ref),
        {
          body: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
          topic: req.get('X-WC-Webhook-Topic'),
          signature: req.get('X-WC-Webhook-Signature'),
          deliveryId: req.get('X-WC-Webhook-Delivery-ID'),
          form: !!req.is('application/x-www-form-urlencoded'),
        },
        req.id,
      ),
  );
}

export function registerIntegrationRoutes(api: Api, config: Config): void {
  api.workspace(
    'integrations:read',
    'get',
    '/integrations',
    { summary: 'Connections of every store and their state', response: integrationsSchema },
    ({ scope }) => listIntegrations(scope),
  );
  api.workspace(
    'integrations:read',
    'get',
    '/integrations/:id',
    { summary: 'One integration with its syncs and webhooks', response: integrationSchema },
    ({ scope, id }) => getIntegration(scope, id),
  );
  api.workspace(
    'integrations:write',
    'patch',
    '/integrations/:id',
    {
      summary: 'Pause, resume or change an integration',
      body: updateIntegrationInput,
      response: integrationSchema,
    },
    async ({ scope, id, body, key }) =>
      getIntegration(scope, await updateIntegration(scope, key, id, body)),
  );
  api.workspace(
    'integrations:run',
    'post',
    '/integrations/:id/test',
    { summary: 'Ask the shop for an answer', body: runInput, response: testResultSchema },
    ({ scope, id, body }) => testIntegration(scope, id, body),
  );
  api.workspace(
    'integrations:run',
    'post',
    '/integrations/:id/sync',
    { summary: 'Start a sync', body: runInput, response: syncStartedSchema },
    async ({ scope, id, body, key }) => ({ jobId: await syncNow(scope, key, id, body) }),
  );
  api.workspace(
    'integrations:run',
    'post',
    '/integrations/:id/scenarios',
    {
      summary: 'Let something happen in the simulated shop',
      body: scenarioInput,
      response: scenarioResultSchema,
    },
    ({ scope, id, body, key }) => runScenario(scope, config, key, id, body),
  );

  api.workspace(
    'activity:read',
    'get',
    '/activity',
    { summary: 'Background jobs, newest first', query: jobsQuery, response: jobsSchema },
    ({ scope, query }) => listJobs(scope, query),
  );
  api.workspace(
    'activity:read',
    'get',
    '/activity/:id',
    { summary: 'One job with every try', response: jobSchema },
    ({ scope, id }) => getJob(scope, id),
  );
  api.workspace(
    'activity:retry',
    'post',
    '/activity/:id/retry',
    { summary: 'Give a stopped job one more try', body: retryJobInput, response: jobSchema },
    async ({ scope, id, body, key }) => getJob(scope, await retryJob(scope, key, id, body)),
  );
  api.workspace(
    'activity:retry',
    'post',
    '/activity/:id/close',
    { summary: 'Close a stopped job for good', body: retryJobInput, response: jobSchema },
    async ({ scope, id, body, key }) => getJob(scope, await closeJob(scope, key, id, body)),
  );

  api.workspace(
    'workspace:read',
    'get',
    '/notifications',
    { summary: 'Alerts for your role', response: notificationsSchema },
    ({ scope }) => listNotifications(scope),
  );
  api.workspace(
    'notifications:write',
    'post',
    '/notifications/:id/read',
    { summary: 'Mark an alert as read', body: readInput },
    ({ scope, id, key }) => markRead(scope, key, id).then(() => undefined),
  );

  api.workspace(
    'activity:read',
    'get',
    '/automations',
    { summary: 'What runs by itself, and daily summaries', response: automationsSchema },
    ({ scope }) => getAutomations(scope),
  );
  api.workspace(
    'automations:write',
    'patch',
    '/automations',
    {
      summary: 'Switch automations on or off',
      body: updateAutomationsInput,
      response: automationsSchema,
    },
    async ({ scope, body, key }) => {
      await updateAutomations(scope, key, body);
      return getAutomations(scope);
    },
  );

  api.workspace(
    'imports:write',
    'get',
    '/imports',
    { summary: 'Order files of a store', query: importsQuery, response: importsSchema },
    ({ scope, query }) => listImports(scope, query),
  );
  api.workspace(
    'imports:write',
    'post',
    '/imports',
    {
      summary: 'Upload an order file. No order is saved yet',
      query: uploadQuery,
      upload: 'text/csv',
      response: importSchema,
    },
    async ({ scope, query, req, key }) =>
      getImport(scope, await uploadImport(scope, key, query, req.body)),
  );
  api.workspace(
    'imports:write',
    'get',
    '/imports/:id',
    { summary: 'One order file and what was found in it', response: importSchema },
    ({ scope, id }) => getImport(scope, id),
  );
  api.workspace(
    'imports:write',
    'post',
    '/imports/:id/check',
    {
      summary: 'Check the file with these columns. Nothing is imported',
      body: mappingInput,
      response: importSchema,
    },
    async ({ scope, id, body, key }) => getImport(scope, await checkImport(scope, key, id, body)),
  );
  api.workspace(
    'imports:write',
    'post',
    '/imports/:id/commit',
    { summary: 'Import the checked orders', body: commitImportInput, response: importSchema },
    async ({ scope, id, body, key }) => getImport(scope, await commitImport(scope, key, id, body)),
  );
}
