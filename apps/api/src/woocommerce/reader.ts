import { JobError } from './errors';

/** One read from a WooCommerce REST API v3. There is no way to write. */
export interface Reply {
  status: number;
  /** Seconds from a Retry-After header. */
  retryAfter: number | null;
  body: unknown;
}
export type Transport = (path: string, params: Record<string, string>) => Promise<Reply>;

/** What the adapter can do. Writing to the other shop is not one of them. */
export const CAPABILITIES = {
  readOrders: true,
  readProducts: true,
  readStock: true,
  write: false,
} as const;

export const PAGE_SIZE = 20;
/** Far above any real shop of this size. Stops a server that never ends its list. */
const MAX_PRODUCT_PAGES = 50;
const CATALOGUE_PAGE = 100;

const wooDate = (date: Date) => date.toISOString().slice(0, 19);

/** Refused answers in our own words. What the other server wrote is never repeated. */
function check(reply: Reply): unknown[] {
  const { status, body } = reply;
  if (status === 200 && Array.isArray(body)) return body as unknown[];
  if (status === 401 || status === 403) {
    throw new JobError('credentials', 'The shop refused the key. It may be wrong or withdrawn.');
  }
  if (status === 429) {
    const wait = (reply.retryAfter ?? 0) * 1000;
    throw new JobError('rateLimited', 'The shop asked us to slow down.', wait);
  }
  if (status >= 500) throw new JobError('unavailable', `The shop answered with error ${status}.`);
  if (status === 200) throw new JobError('invalid', 'The answer is not a list.');
  throw new JobError('invalid', `The shop refused the request with status ${status}.`);
}

/**
 * The read-only WooCommerce adapter. The simulator and a real shop differ only
 * in the transport, so both are read by exactly this code.
 */
export function createReader(send: Transport) {
  const list = async (path: string, params: Record<string, string>) =>
    check(await send(path, params));
  return {
    async test(): Promise<void> {
      await list('/orders', { per_page: '1' });
    },

    /** Orders changed after a moment, oldest change first. */
    async orders(modifiedAfter: Date, page: number) {
      const orders = await list('/orders', {
        modified_after: wooDate(modifiedAfter),
        dates_are_gmt: 'true',
        orderby: 'modified',
        order: 'asc',
        status: 'any',
        per_page: String(PAGE_SIZE),
        page: String(page),
      });
      return { orders, more: orders.length >= PAGE_SIZE };
    },

    /** The whole catalogue. Variations are listed under their product. */
    async products(): Promise<unknown[]> {
      const all = async (path: string) => {
        const items: unknown[] = [];
        for (let page = 1; page <= MAX_PRODUCT_PAGES; page += 1) {
          const batch = await list(path, {
            orderby: 'id',
            order: 'asc',
            per_page: String(CATALOGUE_PAGE),
            page: String(page),
          });
          items.push(...batch);
          if (batch.length < CATALOGUE_PAGE) return items;
        }
        throw new JobError('unsupported', 'The catalogue is larger than AXIS reads.');
      };
      const products = await all('/products');
      const items: unknown[] = [];
      for (const product of products) {
        const { id, type, name, categories } = (product ?? {}) as Record<string, unknown>;
        if (type !== 'variable') items.push(product);
        else if (Number.isSafeInteger(id)) {
          const variations = await all(`/products/${String(id)}/variations`);
          items.push(
            // A variation has no name of its own in the documented format.
            ...variations.map((item) => ({
              ...(item as object),
              ...{ type: 'variation', name, categories },
            })),
          );
        }
      }
      return items;
    },
  };
}
export type ShopReader = ReturnType<typeof createReader>;
