import {
  createSourceInput,
  diagnosticsQuery,
  diagnosticsSchema,
  funnelQuery,
  funnelSchema,
  retryInput,
  sourceSchema,
  sourcesQuery,
  sourcesSchema,
  testEventInput,
  testEventSchema,
  trackedEventSchema,
  trackedEventsQuery,
  trackedEventsSchema,
  updateSourceInput,
} from '@axis/contracts';
import type { Config } from '../config';
import type { Api } from '../http/router';
import { getDiagnostics, getEvent, getFunnel, listEvents, retryDelivery } from '../services/events';
import { createSource, getSource, listSources, sendTest, updateSource } from '../services/sources';

/** Everything here is simulated. No route takes a script, an address or a token. */
export function registerTrackingRoutes(api: Api, config: Config): void {
  api.workspace(
    'pixels:read',
    'get',
    '/pixel-configs',
    { summary: 'Tracking sources of a store', query: sourcesQuery, response: sourcesSchema },
    ({ scope, query }) => listSources(scope, query, config.APP_ORIGIN),
  );
  api.workspace(
    'pixels:write',
    'post',
    '/pixel-configs',
    { summary: 'Add a tracking source', body: createSourceInput, response: sourceSchema },
    async ({ scope, body, key }) => getSource(scope, await createSource(scope, key, body)),
  );
  api.workspace(
    'pixels:write',
    'patch',
    '/pixel-configs/:id',
    {
      summary: 'Change, pause or resume a source',
      body: updateSourceInput,
      response: sourceSchema,
    },
    async ({ scope, id, body, key }) => getSource(scope, await updateSource(scope, key, id, body)),
  );
  api.workspace(
    'pixels:write',
    'post',
    '/pixel-configs/:id/test',
    {
      summary: 'Send one invented event to a source',
      body: testEventInput,
      response: testEventSchema,
    },
    ({ scope, id, body, key }) => sendTest(scope, key, id, body),
  );
  api.workspace(
    'pixels:read',
    'get',
    '/tracking/diagnostics',
    {
      summary: 'Arrivals, results and the event stream of one source',
      query: diagnosticsQuery,
      response: diagnosticsSchema,
    },
    ({ scope, query }) => getDiagnostics(scope, query),
  );
  api.workspace(
    'pixels:read',
    'get',
    '/tracking/events',
    {
      summary: 'Events of one source, newest first',
      query: trackedEventsQuery,
      response: trackedEventsSchema,
    },
    ({ scope, query }) => listEvents(scope, query),
  );
  api.workspace(
    'pixels:read',
    'get',
    '/tracking/events/:id',
    {
      summary: 'One event with its arrivals, content and deliveries',
      response: trackedEventSchema,
    },
    ({ scope, id }) => getEvent(scope, id),
  );
  api.workspace(
    'pixels:write',
    'post',
    '/tracking/deliveries/:id/retry',
    { summary: 'Try a failed delivery once more', body: retryInput, response: trackedEventSchema },
    ({ scope, id, body, key }) => retryDelivery(scope, key, id, body),
  );
  api.workspace(
    'pixels:read',
    'get',
    '/tracking/funnel',
    { summary: 'Visits per step for one source', query: funnelQuery, response: funnelSchema },
    ({ scope, query }) => getFunnel(scope, query),
  );
}
