import type { Request } from 'express';
import {
  cartQuery,
  cartSchema,
  catalogSchema,
  checkoutInput,
  checkoutSchema,
  receiptSchema,
  shopProductSchema,
} from '@axis/contracts';
import type { Config } from '../config';
import { requireKey, type Api } from '../http/router';
import {
  checkout,
  getCart,
  getCatalog,
  getReceipt,
  getShopProduct,
  openShop,
} from '../services/shop';

/** The public shop. None of these routes can reach merchant data. */
export function registerShopRoutes(api: Api, config: Config): void {
  const shopOf = (req: Request) => openShop(req.session, String(req.params.storeSlug), req.id);

  api.public(
    'get',
    '/public/stores/:storeSlug/catalog',
    { summary: 'What the shop sells', response: catalogSchema },
    async ({ req }) => getCatalog(await shopOf(req)),
  );
  api.public(
    'get',
    '/public/stores/:storeSlug/products/:productSlug',
    { summary: 'One product with its variants', response: shopProductSchema },
    async ({ req }) => getShopProduct(await shopOf(req), String(req.params.productSlug)),
  );
  api.public(
    'get',
    '/public/stores/:storeSlug/cart',
    { summary: 'Price a cart and check its stock', query: cartQuery, response: cartSchema },
    async ({ req, query }) => getCart(await shopOf(req), query.items),
  );
  api.session(
    'post',
    '/public/stores/:storeSlug/checkout',
    {
      summary: 'Place one order with a simulated payment',
      body: checkoutInput,
      response: checkoutSchema,
    },
    async ({ req, session, body }) => {
      const key = requireKey(req);
      return checkout(await shopOf(req), session, key, body, config.SESSION_SECRET);
    },
  );
  api.public(
    'get',
    '/public/orders/:receiptToken',
    { summary: 'The receipt for one order', response: receiptSchema },
    ({ req }) => getReceipt(req.session, String(req.params.receiptToken), req.id),
  );
}
