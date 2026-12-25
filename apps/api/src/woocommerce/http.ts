import { lookup as systemLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { JobError } from './errors';
import type { Transport } from './reader';

const TIMEOUT = 10_000;
const MAX_BYTES = 5 * 1024 * 1024;

/** Addresses that are not on the public internet, cloud metadata included. */
const PRIVATE = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) {
  PRIVATE.addSubnet(net, prefix, 'ipv4');
}
/** Global IPv6 is 2000::/3. Inside it, these carry or hide other addresses. */
const GLOBAL6 = new BlockList();
GLOBAL6.addSubnet('2000::', 3, 'ipv6');
for (const [net, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  PRIVATE.addSubnet(net, prefix, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !PRIVATE.check(address, 'ipv4');
  return family === 6 && GLOBAL6.check(address, 'ipv6') && !PRIVATE.check(address, 'ipv6');
}

export interface ShopConnection {
  /** Where the shop lives, for example https://shop.example.com */
  url: string;
  key: string;
  secret: string;
  /** Hosts that were approved. Anything else is refused before a connection is made. */
  allowedHosts: readonly string[];
  /** Hosts on the developer's own machine, which may use http and private addresses. */
  localHosts?: readonly string[];
  timeout?: number;
  lookup?: typeof systemLookup;
}

const refused = (message: string) => new JobError('unsupported', message);

/**
 * Reads from a real WooCommerce shop. Nothing in AXIS creates one yet, because
 * no shop may be connected. It only sends GET, follows no redirect, and checks
 * the address it really connects to, so a name cannot lead inside the network.
 */
export function httpTransport(connection: ShopConnection): Transport {
  const base = URL.canParse(connection.url) ? new URL(connection.url) : null;
  if (!base) throw refused('The shop address is not valid.');
  const local = connection.localHosts?.includes(base.hostname) ?? false;
  if (!local && !connection.allowedHosts.includes(base.hostname)) {
    throw refused('This host is not on the list of approved shops.');
  }
  if (base.protocol !== 'https:' && !(local && base.protocol === 'http:')) {
    throw refused('The shop must be reached over https.');
  }
  if (base.username || base.password || (base.port && !local)) {
    throw refused('The shop address must not contain a login or a port.');
  }
  const literal = isIP(base.hostname.replace(/^\[|\]$/g, ''));
  if (literal && !local) throw refused('The shop must be reached by its name.');

  const resolve = connection.lookup ?? systemLookup;
  // Runs for every connection, and the socket uses exactly the address checked here.
  const lookup: LookupFunction = (hostname, options, callback) => {
    resolve(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, '');
      const found = addresses[0];
      if (!found || (!local && !addresses.every((item) => isPublicAddress(item.address)))) {
        return callback(Object.assign(new Error('refused'), { code: 'EPRIVATE' }), '');
      }
      if (options.all) callback(null, addresses);
      else callback(null, found.address, found.family);
    });
  };
  const { key, secret, timeout = TIMEOUT } = connection;

  return (path, params) =>
    new Promise((done, fail) => {
      const url = new URL(`${base.pathname.replace(/\/$/, '')}/wp-json/wc/v3${path}`, base);
      url.search = new URLSearchParams(params).toString();
      const request = (url.protocol === 'https:' ? https : http).get(
        url,
        {
          lookup,
          agent: false,
          signal: AbortSignal.timeout(timeout),
          headers: {
            Accept: 'application/json',
            Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`,
          },
        },
        (response) => {
          const status = response.statusCode ?? 0;
          const retryAfter = Number(response.headers['retry-after']);
          const reply = {
            status,
            retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
          };
          if (status !== 200) {
            // Its text could hold anything, so it is not even read.
            response.destroy();
            done({ ...reply, body: null });
            return;
          }
          const parts: Buffer[] = [];
          let size = 0;
          response.on('data', (part: Buffer) => {
            size += part.length;
            if (size > MAX_BYTES) request.destroy(refused('The answer of the shop is too large.'));
            else parts.push(part);
          });
          response.on('error', (error) => fail(explain(error)));
          response.on('end', () => {
            try {
              done({ ...reply, body: JSON.parse(Buffer.concat(parts).toString('utf8')) });
            } catch {
              fail(new JobError('invalid', 'The shop did not answer with JSON.'));
            }
          });
        },
      );
      request.on('error', (error) => fail(explain(error)));
    });
}

function explain(error: Error & { code?: string }): JobError {
  if (error instanceof JobError) return error;
  if (error.code === 'EPRIVATE') return refused('The shop name leads to a private address.');
  if (error.name === 'AbortError' || error.name === 'TimeoutError' || error.code === 'ETIMEDOUT') {
    return new JobError('timeout', 'The shop did not answer in time.');
  }
  return new JobError('unavailable', 'The shop could not be reached.');
}
