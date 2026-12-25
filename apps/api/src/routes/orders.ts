import {
  cancelOrderInput,
  createOrderInput,
  customerOptionsQuery,
  customerOptionsSchema,
  editOrderInput,
  fulfillmentQuery,
  fulfillmentSchema,
  fulfillOrderInput,
  noteInput,
  orderDetailSchema,
  orderQueuesSchema,
  ordersQuery,
  ordersSchema,
  quoteInput,
  quoteSchema,
  storeQuery,
  versionInput,
} from '@axis/contracts';
import type { Api } from '../http/router';
import { getFulfillmentQueue } from '../services/fulfillment';
import {
  addNote,
  cancelOrder,
  confirmDraft,
  createOrder,
  editDraft,
  fulfillOrder,
  quoteOrder,
  recordPayment,
} from '../services/order-commands';
import { getOrder, getOrderQueues, listOrders, searchCustomers } from '../services/orders';

export function registerOrderRoutes(api: Api): void {
  const response = orderDetailSchema;

  api.workspace(
    'orders:read',
    'get',
    '/orders',
    { summary: 'Orders, newest first', query: ordersQuery, response: ordersSchema },
    ({ scope, query }) => listOrders(scope, query),
  );
  api.workspace(
    'orders:read',
    'get',
    '/orders/queues',
    { summary: 'Number of orders in each queue', query: storeQuery, response: orderQueuesSchema },
    ({ scope, query }) => getOrderQueues(scope, query),
  );
  api.workspace(
    'orders:read',
    'get',
    '/fulfillment',
    {
      summary: 'Paid orders to pack, oldest first',
      query: fulfillmentQuery,
      response: fulfillmentSchema,
    },
    ({ scope, query }) => getFulfillmentQueue(scope, query),
  );
  api.workspace(
    'orders:read',
    'get',
    '/orders/:id',
    { summary: 'One order with its history', response },
    ({ scope, id }) => getOrder(scope, id),
  );
  api.workspace(
    'orders:write',
    'get',
    '/customer-options',
    {
      summary: 'Customer names to choose from',
      query: customerOptionsQuery,
      response: customerOptionsSchema,
    },
    ({ scope, query }) => searchCustomers(scope, query),
  );
  api.workspace(
    'orders:write',
    'post',
    '/orders/quote',
    { summary: 'Price a basket without saving it', body: quoteInput, response: quoteSchema },
    ({ scope, body }) => quoteOrder(scope, body),
  );
  api.workspace(
    'orders:write',
    'post',
    '/orders',
    { summary: 'Save a draft or place a manual order', body: createOrderInput, response },
    async ({ scope, key, body }) => getOrder(scope, await createOrder(scope, key, body)),
  );
  api.workspace(
    'orders:write',
    'patch',
    '/orders/:id',
    { summary: 'Change a draft', body: editOrderInput, response },
    async ({ scope, key, id, body }) => getOrder(scope, await editDraft(scope, key, id, body)),
  );
  api.workspace(
    'orders:write',
    'post',
    '/orders/:id/confirm',
    { summary: 'Place a draft and reserve its stock', body: versionInput, response },
    async ({ scope, key, id, body }) => getOrder(scope, await confirmDraft(scope, key, id, body)),
  );
  api.workspace(
    'orders:write',
    'post',
    '/orders/:id/payment',
    { summary: 'Record a simulated payment', body: versionInput, response },
    async ({ scope, key, id, body }) => getOrder(scope, await recordPayment(scope, key, id, body)),
  );
  api.workspace(
    'orders:write',
    'post',
    '/orders/:id/fulfill',
    { summary: 'Send some or all of the open units', body: fulfillOrderInput, response },
    async ({ scope, key, id, body }) => getOrder(scope, await fulfillOrder(scope, key, id, body)),
  );
  api.workspace(
    'orders:write',
    'post',
    '/orders/:id/cancel',
    { summary: 'Cancel an order or its open units', body: cancelOrderInput, response },
    async ({ scope, key, id, body }) => getOrder(scope, await cancelOrder(scope, key, id, body)),
  );
  api.workspace(
    'orders:note',
    'post',
    '/orders/:id/notes',
    { summary: 'Add an internal note', body: noteInput, response },
    async ({ scope, key, id, body }) => getOrder(scope, await addNote(scope, key, id, body)),
  );
}
