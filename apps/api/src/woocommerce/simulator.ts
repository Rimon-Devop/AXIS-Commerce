import mongoose from 'mongoose';
import type { ShopAnswer } from '@axis/contracts';
import type { IntegrationDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { JobError } from './errors';
import type { Transport } from './reader';

const { trusted } = mongoose;

/** What goes wrong on this try, or null when the shop answers. */
function trouble(answer: ShopAnswer, tries: number): Transport | null {
  const timeout: Transport = async () => {
    throw new JobError('timeout', 'The shop did not answer in time (simulated).');
  };
  if (answer === 'fail' || (answer === 'timeoutOnce' && tries <= 1)) return timeout;
  if (answer === 'limitOnce' && tries <= 1) {
    return async () => ({ status: 429, retryAfter: 20, body: null });
  }
  return null;
}

/**
 * Stands in for a WooCommerce shop. It answers the requests of the adapter in
 * the documented format from its own records, and opens no connection.
 */
export function simulatedShop(
  scope: WorkspaceScope,
  integration: Pick<IntegrationDoc, '_id' | 'answer'>,
  tries: number,
): Transport {
  const failing = trouble(integration.answer, tries);
  if (failing) return failing;
  const integrationId = integration._id;
  return async (path, params) => {
    const page = Number(params.page ?? 1);
    const size = Number(params.per_page ?? 10);
    const part = (items: unknown[]) => ({
      status: 200,
      retryAfter: null,
      body: items.slice((page - 1) * size, page * size),
    });
    if (path === '/orders') {
      const after = params.modified_after ? new Date(`${params.modified_after}Z`) : new Date(0);
      const orders = await scope.find(
        'ShopRecord',
        { integrationId, kind: 'order', modifiedAt: trusted({ $gt: after }) },
        { sort: { modifiedAt: 1, number: 1 } },
      );
      return part(orders.map((record) => record.payload));
    }
    const products = await scope.find(
      'ShopRecord',
      { integrationId, kind: 'product' },
      { sort: { number: 1 } },
    );
    type Payload = { type: string; parent_id: number };
    const payloads = products.map((record) => record.payload as Payload);
    if (path === '/products') return part(payloads.filter((item) => item.type !== 'variation'));
    const parent = /^\/products\/(\d+)\/variations$/.exec(path)?.[1];
    if (parent) return part(payloads.filter((item) => item.parent_id === Number(parent)));
    return { status: 404, retryAfter: null, body: null };
  };
}
