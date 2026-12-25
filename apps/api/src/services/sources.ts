import { randomInt, randomUUID } from 'node:crypto';
import { CONSENT_CHOICES, NO_CONSENT } from '@axis/commerce-domain';
import type { CreateSource, Source, Sources, TestEvent, UpdateSource } from '@axis/contracts';
import { audit, runOnce, stale, uniqueField } from '../db/command';
import type { StoreDoc, TrackingSourceDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';
import { dispatch } from './dispatch';
import { requireNative, requireStore } from './shared';
import { recordArrival, sourcesOf } from './tracking';

const MAX_SOURCES = 5;
const TAKEN = 'Another source of this store has this name.';

export async function requireSource(
  scope: WorkspaceScope,
  id: string,
): Promise<{ source: TrackingSourceDoc; store: StoreDoc }> {
  const source = await scope.findOne('TrackingSource', { _id: id });
  const store = source && (await scope.findOne('Store', { _id: source.storeId }));
  if (!store) throw notFound('Tracking source not found.');
  return { source, store };
}

async function describe(scope: WorkspaceScope, source: TrackingSourceDoc): Promise<Source> {
  const [last] = await scope.find(
    'EventDelivery',
    { sourceId: source._id },
    { sort: { at: -1, _id: -1 }, limit: 1 },
  );
  const { version, provider, name, publicId, events, consent, behaviour, state } = source;
  return {
    id: String(source._id),
    ...{ version, provider, name, publicId, events, consent, behaviour, state },
    lastEventAt: last?.at.toISOString() ?? null,
  };
}
export const getSource = async (scope: WorkspaceScope, id: string) =>
  describe(scope, (await requireSource(scope, id)).source);

export async function listSources(
  scope: WorkspaceScope,
  query: { store: string },
  origin: string,
): Promise<Sources> {
  const store = await requireStore(scope, query.store);
  const sources = await sourcesOf(scope, store);
  return { origin, items: await Promise.all(sources.map((source) => describe(scope, source))) };
}

/** An invented number in the style of each kind of source. */
const inventId = (provider: Source['provider']) =>
  provider === 'firstParty' ? `AXIS-${randomInt(1e5, 1e6)}` : `SIM-${randomInt(1e9, 1e10)}`;

export async function createSource(
  scope: WorkspaceScope,
  key: string,
  input: CreateSource,
): Promise<string> {
  const store = await requireStore(scope, input.store);
  requireNative(store);
  const { provider, name, events, consent, behaviour } = input;
  return uniqueField('name', 'name', TAKEN, () =>
    runOnce(scope, key, 'source.create', input, async (tx) => {
      if ((await sourcesOf(scope, store, tx)).length >= MAX_SOURCES) {
        throw new HttpError(409, 'TOO_MANY', `A store can have ${MAX_SOURCES} sources.`);
      }
      const [id] = await scope.insert(
        'TrackingSource',
        [
          {
            provider,
            name,
            events,
            consent,
            behaviour,
            storeId: store._id,
            publicId: inventId(provider),
          },
        ],
        tx,
      );
      await audit(scope, tx, {
        action: 'source.created',
        resourceType: 'source',
        resourceId: id,
        summary: `Tracking source ${name} added`,
      });
      return String(id);
    }),
  );
}

export async function updateSource(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: UpdateSource,
): Promise<string> {
  const { source } = await requireSource(scope, id);
  if (!CONSENT_CHOICES[source.provider].includes(input.consent)) {
    const message = 'This source needs a stricter consent rule.';
    throw new HttpError(400, 'INVALID_REQUEST', message, [{ path: 'consent', message }]);
  }
  const { version, ...fields } = input;
  return uniqueField('name', 'name', TAKEN, () =>
    runOnce(scope, key, `source.edit:${id}`, input, async (tx) => {
      const saved = await scope.update(
        'TrackingSource',
        { _id: source._id, version },
        { $set: fields, $inc: { version: 1 } },
        tx,
      );
      if (!saved) throw stale();
      const change =
        source.state === input.state ? 'changed' : input.state === 'paused' ? 'paused' : 'resumed';
      await audit(scope, tx, {
        action: `source.${change}`,
        resourceType: 'source',
        resourceId: source._id,
        summary: `Tracking source ${input.name} ${change}`,
      });
      return id;
    }),
  );
}

/** Sends an invented event down the same path as a real one, to this source only. */
export async function sendTest(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: TestEvent,
): Promise<{ eventId: string }> {
  const { source, store } = await requireSource(scope, id);
  const eventId = await runOnce(scope, key, `source.test:${id}`, input, async (tx) => {
    const name = `test-${randomUUID()}`;
    const at = scope.eventTime();
    const copies = { both: ['server', 'browser'], twice: ['browser', 'browser'] } as const;
    const { arrivals } = input;
    for (const from of arrivals === 'both' || arrivals === 'twice'
      ? copies[arrivals]
      : [arrivals]) {
      await recordArrival(scope, tx, store, [source], {
        name: input.event,
        eventId: name,
        from,
        at,
        consent: input.consent ? { analytics: true, marketing: true } : NO_CONSENT,
        visit: 'test',
        test: true,
      });
    }
    const event = await scope.findOne('TrackingEvent', { storeId: store._id, eventId: name }, tx);
    return String(event?._id);
  });
  await dispatch(scope, { sourceId: source._id, test: true });
  return { eventId };
}
