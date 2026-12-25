import { createHmac, timingSafeEqual } from 'node:crypto';

/** WooCommerce signs the exact bytes of the body: HMAC-SHA256, written as base64. */
export const sign = (body: Buffer | string, secret: string): string =>
  createHmac('sha256', secret).update(body).digest('base64');

export function signatureMatches(body: Buffer, given: string | undefined, secret: string): boolean {
  const expected = Buffer.from(sign(body, secret));
  const actual = Buffer.from(given ?? '');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * The simulated shop's webhook secret. It is derived when needed, so none is
 * stored. A real shop's secret would come from its owner and need encryption.
 */
export const webhookSecret = (ref: string, serverSecret: string): string =>
  createHmac('sha256', serverSecret).update(`webhook:${ref}`).digest('hex');
