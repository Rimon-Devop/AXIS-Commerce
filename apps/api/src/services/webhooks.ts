import type { Config } from '../config';
import { duplicateOf, transact } from '../db/command';
import { Integration, WorkspaceModel, type IntegrationDoc, type WorkspaceDoc } from '../db/models';
import { systemScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';
import type { WebhookAnswer } from '@axis/contracts';
import { reduceOrder } from '../woocommerce/normalize';
import { signatureMatches, webhookSecret } from '../woocommerce/signature';
import { enqueue } from './jobs';

/** Order events AXIS uses. Others are answered politely and left alone. */
const TOPICS = ['order.created', 'order.updated', 'order.deleted', 'order.restored'];

export interface Delivery {
  body: Buffer;
  topic: string | undefined;
  signature: string | undefined;
  deliveryId: string | undefined;
  form: boolean;
}

/**
 * Takes a webhook of another shop. It only checks and stores. The worker does
 * the rest, so the answer is quick and an accepted event cannot get lost.
 */
export async function receiveWebhook(
  config: Pick<Config, 'SESSION_SECRET'>,
  ref: string,
  delivery: Delivery,
  requestId: string,
): Promise<WebhookAnswer> {
  const integration = /^[0-9a-f]{24}$/.test(ref)
    ? await Integration.findOne({ ref, state: 'active' }).lean<IntegrationDoc>()
    : null;
  const workspace =
    integration && (await WorkspaceModel.findById(integration.workspaceId).lean<WorkspaceDoc>());
  // Unknown and paused look the same from outside.
  if (!integration || !workspace) throw notFound('No active webhook at this address.');

  // WooCommerce checks the address with an unsigned form when a webhook is first saved.
  if (delivery.form && /^webhook_id=\d+$/.test(delivery.body.toString('latin1'))) {
    return { result: 'pong' };
  }
  if (
    !signatureMatches(delivery.body, delivery.signature, webhookSecret(ref, config.SESSION_SECRET))
  ) {
    throw new HttpError(401, 'BAD_SIGNATURE', 'The signature does not match.');
  }
  const { topic = '', deliveryId = '' } = delivery;
  if (!TOPICS.includes(topic)) return { result: 'ignored' };
  if (!/^[\w-]{1,100}$/.test(deliveryId)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'The delivery ID is missing or not valid.');
  }
  let payload: unknown;
  try {
    payload = JSON.parse(delivery.body.toString('utf8'));
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'The request is not valid JSON.');
  }
  const reduced = reduceOrder(payload);
  const orderNumber = String(reduced.number ?? reduced.id ?? '').slice(0, 40) || null;
  const scope = systemScope(workspace, integration.name, requestId);
  const integrationId = integration._id;

  const store = () =>
    transact(async (tx): Promise<WebhookAnswer> => {
      const known = { integrationId, deliveryId };
      if (await scope.update('InboxMessage', known, { $inc: { repeats: 1 } }, tx)) {
        return { result: 'duplicate' };
      }
      const receivedAt = scope.eventTime();
      const [id] = await scope.insert(
        'InboxMessage',
        [{ ...known, topic, receivedAt, payload: reduced, orderNumber }],
        tx,
      );
      const jobId = await enqueue(scope, tx, {
        type: 'webhook',
        key: `webhook:${String(id)}`,
        title: orderNumber ? `Order ${orderNumber} from ${integration.name}` : integration.name,
        subjectId: id,
        integrationId,
      });
      await scope.update('InboxMessage', { _id: id }, { $set: { jobId } }, tx);
      await scope.update(
        'Integration',
        { _id: integrationId },
        { $set: { lastEventAt: receivedAt } },
        tx,
      );
      return { result: 'accepted' };
    });
  try {
    return await store();
  } catch (error) {
    // The same delivery arrived twice at once and the other copy was first.
    if ('deliveryId' in duplicateOf(error)) return store();
    throw error;
  }
}
