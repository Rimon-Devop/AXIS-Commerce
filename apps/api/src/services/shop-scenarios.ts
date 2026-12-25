import { randomUUID } from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import type { Currency } from '@axis/commerce-domain';
import type { ScenarioResult, ShopScenario } from '@axis/contracts';
import type { Config } from '../config';
import { runOnce } from '../db/command';
import type { WorkspaceScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';
import { wooOrder } from '../woocommerce/invent';
import { sign, webhookSecret } from '../woocommerce/signature';
import { receiveWebhook } from './webhooks';

const { trusted } = mongoose;
type Payload = Record<string, unknown> & { number: string; status: string };
interface Sent {
  topic: string;
  body: string;
  deliveryId: string;
  forged?: true;
}

const seconds = (date: Date) => Math.floor(date.getTime() / 1000) * 1000;

/**
 * Lets something happen in the simulated shop. The shop then sends its signed
 * webhooks to the same function that answers the public address.
 */
export async function runScenario(
  scope: WorkspaceScope,
  config: Pick<Config, 'SESSION_SECRET'>,
  key: string,
  id: string,
  { scenario }: { scenario: ShopScenario },
): Promise<ScenarioResult> {
  const integration = await scope.findOne('Integration', { _id: id });
  const store = integration && (await scope.findOne('Store', { _id: integration.storeId }));
  if (!store) throw notFound('Integration not found.');
  const integrationId = integration._id;

  /** Two changes never share a second, as WooCommerce dates have nothing smaller. */
  const nextMoment = async (tx: ClientSession) => {
    const [last] = await scope.find(
      'ShopRecord',
      { integrationId, kind: 'order' },
      { sort: { modifiedAt: -1 }, limit: 1, tx },
    );
    return new Date(Math.max(seconds(scope.eventTime()), (last?.modifiedAt.getTime() ?? 0) + 1000));
  };
  const placeOrder = async (tx: ClientSession): Promise<Payload> => {
    const [records, last] = [
      await scope.find('ShopRecord', { integrationId, kind: 'product' }, { tx }),
      await scope.find(
        'ShopRecord',
        { integrationId, kind: 'order' },
        { sort: { number: -1 }, limit: 1, tx },
      ),
    ];
    const number = (last[0]?.number ?? 1000) + 1;
    const goods = records.filter((record) => {
      const { type, stock_quantity: stock } = record.payload as Record<string, unknown>;
      return type !== 'variable' && Number(stock) > 0;
    });
    const chosen = goods[number % Math.max(goods.length, 1)];
    if (!chosen) throw new HttpError(409, 'SOLD_OUT', 'The simulated shop has sold everything.');
    const product = chosen.payload as Record<string, unknown> & { stock_quantity: number };
    const variant = await scope.findOne(
      'Variant',
      { storeId: store._id, sku: String(product.sku) },
      tx,
    );
    const parent = records.find((record) => record.number === product.parent_id)?.payload as
      { name?: string } | undefined;
    const customers = await scope.find('Customer', { storeId: store._id }, { limit: 20, tx });
    const customer = customers[number % Math.max(customers.length, 1)];
    const at = await nextMoment(tx);
    const payload = wooOrder({
      number,
      status: 'processing',
      currency: (scenario === 'wrongCurrency' ? 'USD' : store.currency) as Currency,
      createdAt: at,
      modifiedAt: at,
      customer: {
        name: customer?.displayName ?? 'Customer 001',
        email: customer?.emailNormalized ?? `customer-001@${store.slug}.example.test`,
      },
      lines: [
        {
          sku: String(product.sku),
          title: String(product.name ?? parent?.name ?? product.sku),
          quantity: 1,
          lineMinor: variant?.priceMinor ?? 10_000,
          discountMinor: 0,
        },
      ],
      shippingMinor: store.shippingMinor,
      taxBasisPoints: store.taxBasisPoints,
    });
    if (scenario !== 'forged') {
      const order = { integrationId, kind: 'order', number, modifiedAt: at, payload };
      await scope.insert('ShopRecord', [order], tx);
      const left = { ...product, stock_quantity: product.stock_quantity - 1 };
      await scope.update('ShopRecord', { _id: chosen._id }, { $set: { payload: left } }, tx);
    }
    return payload as Payload;
  };
  const complete = async (tx: ClientSession, number?: string): Promise<Payload> => {
    const open = await scope.find(
      'ShopRecord',
      {
        integrationId,
        kind: 'order',
        'payload.status': trusted({ $in: ['processing', 'on-hold'] }),
        ...(number ? { number: Number(number) } : {}),
      },
      { sort: { number: -1 }, limit: 1, tx },
    );
    if (!open[0]) {
      throw new HttpError(
        409,
        'NO_OPEN_ORDER',
        'The shop has no open order. Place a new one first.',
      );
    }
    const at = await nextMoment(tx);
    const payload = {
      ...(open[0].payload as Payload),
      status: 'completed',
      date_modified_gmt: at.toISOString().slice(0, 19),
    };
    await scope.update(
      'ShopRecord',
      { _id: open[0]._id },
      { $set: { payload, modifiedAt: at } },
      tx,
    );
    return payload;
  };
  const message = (topic: string, payload: Payload): Sent => ({
    topic,
    body: JSON.stringify(payload),
    deliveryId: randomUUID(),
  });

  const planned = await runOnce(scope, key, `shop.scenario:${id}`, { scenario }, async (tx) => {
    let sent: Sent[] = [];
    let order: Payload;
    if (scenario === 'orderChanged') {
      order = await complete(tx);
      sent = [message('order.updated', order)];
    } else {
      order = await placeOrder(tx);
      const created = message('order.created', order);
      if (scenario === 'repeated') sent = [created, created];
      else if (scenario === 'forged') sent = [{ ...created, forged: true }];
      else if (scenario === 'outOfOrder') {
        sent = [message('order.updated', await complete(tx, order.number)), created];
      } else if (scenario !== 'lost') sent = [created];
    }
    return JSON.stringify({ order: order.number, sent });
  });
  const { order, sent } = JSON.parse(planned) as { order: string; sent: Sent[] };
  const secret = webhookSecret(integration.ref, config.SESSION_SECRET);
  const answers: ScenarioResult['answers'] = [];
  for (const { topic, body, deliveryId, forged } of sent) {
    const bytes = Buffer.from(body);
    const signature = sign(bytes, forged ? 'a guess' : secret);
    try {
      const delivery = { body: bytes, topic, signature, deliveryId, form: false };
      const { requestId } = scope.actor;
      const { result } = await receiveWebhook(config, integration.ref, delivery, requestId);
      answers.push({ status: 200, result });
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      answers.push({ status: error.status, result: error.message });
    }
  }
  return { order, answers };
}
