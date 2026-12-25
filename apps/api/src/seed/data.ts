import { createHash } from 'node:crypto';
import mongoose, { type Types } from 'mongoose';
import { allocateDiscount, applyBasisPoints, sumMinor, type Currency } from '@axis/commerce-domain';
import type { Role } from '@axis/contracts';

import { DHAKA_CATALOG, HOME_CATALOG, NORTHGATE_CATALOG, type CatalogEntry } from './catalog';
import { buildEvents } from './events';
import {
  buildIntegration,
  lowStockAlert,
  NO_INTEGRATION,
  type IntegrationSeed,
} from './integration';
import { buildLedger, type Ledger, type Person, type Row } from './ledger';

export const DEMO_EMAIL = 'demo-viewer@example.test';
/** Monday 30 November 2026, 17:00 in New York. Everything is relative to this moment. */
export const REFERENCE_AT = new Date('2026-11-30T22:00:00.000Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TAX_BASIS_POINTS = 800;

/** Same name, same ID, on every machine. */
const hex = (name: string) => createHash('sha256').update(name).digest('hex');
const oid = (name: string): Types.ObjectId => new mongoose.Types.ObjectId(hex(name).slice(0, 24));

/** Small seeded generator (mulberry32). Not for security. */
function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]) => items[Math.floor(next() * items.length)] as T,
    chance: (probability: number) => next() < probability,
  };
}

interface StorePlan {
  slug: string;
  name: string;
  type: 'native' | 'imported';
  currency: Currency;
  timezone: string;
  /** Hours the store's zone is behind UTC, only used to place orders in daytime. */
  utcOffsetHours: number;
  catalog: CatalogEntry[];
  channels: { type: 'storefront' | 'manual' | 'csv' | 'simulated'; name: string; weight: number }[];
  prefix: string;
  days: number;
  ordersPerDay: [number, number];
  shippingMinor: number;
  customers: number;
  lastSyncAt: Date | null;
  shopOpen: boolean;
}
interface WorkspacePlan {
  slug: string;
  name: string;
  locations: { code: string; name: string }[];
  stores: StorePlan[];
  seed: number;
}

const PLANS: WorkspacePlan[] = [
  {
    slug: 'tarnwood',
    name: 'Tarnwood',
    seed: 20_261_130,
    locations: [
      { code: 'MAIN', name: 'Main warehouse' },
      { code: 'STUDIO', name: 'Studio shelf' },
      { code: 'DHAKA', name: 'Dhaka stockroom' },
    ],
    stores: [
      {
        slug: 'tarnwood-home',
        name: 'Tarnwood Home',
        type: 'native',
        currency: 'USD',
        timezone: 'America/New_York',
        utcOffsetHours: 5,
        catalog: HOME_CATALOG,
        channels: [
          { type: 'storefront', name: 'Storefront', weight: 6 },
          { type: 'manual', name: 'Manual orders', weight: 2 },
          { type: 'csv', name: 'CSV import', weight: 2 },
        ],
        prefix: 'AX',
        days: 66,
        ordersPerDay: [2, 5],
        shippingMinor: 600,
        customers: 70,
        lastSyncAt: null,
        shopOpen: true,
      },
      {
        slug: 'tarnwood-dhaka',
        name: 'Tarnwood Dhaka',
        type: 'imported',
        currency: 'BDT',
        timezone: 'Asia/Dhaka',
        utcOffsetHours: -6,
        catalog: DHAKA_CATALOG,
        channels: [{ type: 'simulated', name: 'Imported store (simulated)', weight: 1 }],
        prefix: 'DH',
        days: 58,
        ordersPerDay: [0, 2],
        shippingMinor: 12_000,
        customers: 24,
        lastSyncAt: new Date('2026-11-27T04:10:00.000Z'),
        shopOpen: false,
      },
    ],
  },
  {
    // A second tenant. It exists to prove that workspaces cannot see each other.
    slug: 'northgate',
    name: 'Northgate Supply',
    seed: 77,
    locations: [{ code: 'MAIN', name: 'Northgate depot' }],
    stores: [
      {
        slug: 'northgate-supply',
        name: 'Northgate Supply',
        type: 'native',
        currency: 'USD',
        timezone: 'America/New_York',
        utcOffsetHours: 5,
        catalog: NORTHGATE_CATALOG,
        channels: [{ type: 'storefront', name: 'Storefront', weight: 1 }],
        prefix: 'NG',
        days: 30,
        ordersPerDay: [0, 1],
        shippingMinor: 500,
        customers: 8,
        lastSyncAt: null,
        shopOpen: false,
      },
    ],
  },
];

export const SEED_USERS: { email: string; name: string; workspace: string; role: Role }[] = [
  { email: 'owner@example.test', name: 'Olive Marsh', workspace: 'tarnwood', role: 'owner' },
  {
    email: 'operations@example.test',
    name: 'Theo Lane',
    workspace: 'tarnwood',
    role: 'operations',
  },
  { email: 'inventory@example.test', name: 'Ines Ford', workspace: 'tarnwood', role: 'inventory' },
  { email: 'marketing@example.test', name: 'Milo Hart', workspace: 'tarnwood', role: 'marketing' },
  { email: 'support@example.test', name: 'Suri Vale', workspace: 'tarnwood', role: 'support' },
  { email: DEMO_EMAIL, name: 'Demo viewer', workspace: 'tarnwood', role: 'viewer' },
  {
    email: 'owner@northgate.example.test',
    name: 'Noel Birch',
    workspace: 'northgate',
    role: 'owner',
  },
];

/** Which customers carry a tag: one in so many, always the same ones. */
const TAGS: [tag: string, every: number][] = [
  ['gift buyer', 9],
  ['newsletter', 4],
  ['trade', 13],
];

export type SeedOrder = ReturnType<typeof buildOrders>[number];
export interface SeedData extends Ledger, IntegrationSeed {
  users: Row[];
  workspaces: Row[];
  memberships: Row[];
  stores: Row[];
  channels: Row[];
  locations: Row[];
  products: Row[];
  variants: Row[];
  balances: Row[];
  customers: Row[];
  orders: SeedOrder[];
  notes: Row[];
  counters: Row[];
  sources: Row[];
  trackingEvents: Row[];
  deliveries: Row[];
  automations: Row[];
}

interface SeedVariant {
  _id: Types.ObjectId;
  sku: string;
  title: string;
  label: string | null;
  priceMinor: number;
}

function buildOrders(
  plan: StorePlan,
  ids: { workspaceId: Types.ObjectId; storeId: Types.ObjectId },
  variants: SeedVariant[],
  customers: { _id: Types.ObjectId; displayName: string }[],
  seed: number,
) {
  const rng = random(seed);
  const channels = plan.channels.flatMap((c) => Array.from({ length: c.weight }, () => c));
  const times: Date[] = [];
  const firstDay = Date.UTC(2026, 10, 30) - (plan.days - 1) * DAY;
  for (let i = 0; i < plan.days; i += 1) {
    const weekend = [0, 6].includes(new Date(firstDay + i * DAY).getUTCDay());
    const count = rng.int(...plan.ordersPerDay) + (weekend && plan.ordersPerDay[1] > 2 ? 1 : 0);
    for (let n = 0; n < count; n += 1) {
      const minutes = rng.int(0, 24 * 60 - 1);
      times.push(new Date(firstDay + i * DAY + plan.utcOffsetHours * HOUR + minutes * 60_000));
    }
  }
  const placed = times.filter((t) => t < REFERENCE_AT).sort((a, b) => a.getTime() - b.getTime());

  return placed.map((orderedAt, index) => {
    const number = 1001 + index;
    const channel = rng.pick(channels);
    const customer = rng.pick(customers);
    const chosen = new Map<SeedVariant, number>();
    const lines = rng.pick([1, 1, 1, 2, 2, 3]);
    while (chosen.size < lines) chosen.set(rng.pick(variants), rng.pick([1, 1, 1, 2, 2, 3]));

    const picked = [...chosen].map(([variant, quantity]) => ({
      variant,
      quantity,
      lineMinor: variant.priceMinor * quantity,
    }));
    const merchandiseMinor = sumMinor(picked.map((line) => line.lineMinor));
    const discountPercent = rng.chance(0.18) ? rng.pick([5, 10, 15]) : 0;
    const discountMinor = applyBasisPoints(merchandiseMinor, discountPercent * 100);
    const discounts = allocateDiscount(
      discountMinor,
      picked.map((line) => line.lineMinor),
    );

    // State follows age. Imported and older orders are settled.
    const ageHours = (REFERENCE_AT.getTime() - orderedAt.getTime()) / HOUR;
    const open = plan.type === 'native' && ageHours < 96 && rng.chance(ageHours < 40 ? 0.85 : 0.4);
    const cancelled = !open && rng.chance(0.06);
    const partial = open && lines > 1 && rng.chance(0.4);
    const unpaid = open && !partial && channel.type === 'manual';
    const fulfillment = cancelled || (open && !partial) ? 'unfulfilled' : 'fulfilled';

    const items = picked.map((line, i) => ({
      variantId: line.variant._id,
      sku: line.variant.sku,
      title: line.variant.label
        ? `${line.variant.title}, ${line.variant.label}`
        : line.variant.title,
      quantity: line.quantity,
      unitPriceMinor: line.variant.priceMinor,
      lineMinor: line.lineMinor,
      discountMinor: discounts[i] as number,
      fulfilledQuantity:
        partial && i > 0 ? 0 : fulfillment === 'fulfilled' || partial ? line.quantity : 0,
      returnedQuantity: 0,
      returnedMinor: 0,
    }));
    const taxMinor = applyBasisPoints(merchandiseMinor - discountMinor, TAX_BASIS_POINTS);
    return {
      _id: oid(`${ids.storeId.toHexString()}:order:${number}`),
      ...ids,
      channelId: oid(`${ids.storeId.toHexString()}:channel:${channel.type}`),
      customerId: customer._id,
      customerName: customer.displayName,
      orderNo: `${plan.prefix}-${number}`,
      ...(channel.type === 'csv'
        ? { externalId: `csv-${number}` }
        : channel.type === 'simulated'
          ? { externalId: String(number) }
          : {}),
      status: cancelled ? 'cancelled' : open ? 'confirmed' : 'completed',
      paymentStatus: cancelled ? 'voided' : unpaid ? 'unpaid' : 'simulatedPaid',
      fulfillmentStatus: partial ? 'partiallyFulfilled' : fulfillment,
      currency: plan.currency,
      items,
      units: sumMinor(items.map((item) => item.quantity)),
      discountPercent,
      merchandiseMinor,
      discountMinor,
      shippingMinor: plan.shippingMinor,
      taxMinor,
      totalMinor: merchandiseMinor - discountMinor + plan.shippingMinor + taxMinor,
      returnedMinor: 0,
      refundedMinor: 0,
      orderedAt,
      sourceStatus: null as string | null,
      sourceUpdatedAt: null as Date | null,
      sourceHash: null as string | null,
      version: 0,
    };
  });
}

const emptySeed = (): SeedData => ({
  users: [],
  workspaces: [],
  memberships: [],
  stores: [],
  channels: [],
  locations: [],
  products: [],
  variants: [],
  balances: [],
  customers: [],
  orders: [],
  movements: [],
  reservations: [],
  fulfillments: [],
  payments: [],
  returns: [],
  audits: [],
  notes: [],
  counters: [],
  sources: [],
  trackingEvents: [],
  deliveries: [],
  automations: [],
  ...structuredClone(NO_INTEGRATION),
});

/** Adds one workspace. The key decides every ID, so a copy shares none with its original. */
function addWorkspace(
  data: SeedData,
  plan: WorkspacePlan,
  key: string,
  copy: { demoCopy: true; expiresAt: Date } | null = null,
): Types.ObjectId {
  const workspaceId = oid(`workspace:${key}`);
  data.workspaces.push({
    _id: workspaceId,
    slug: plan.slug,
    name: plan.name,
    demo: true,
    referenceAt: REFERENCE_AT,
    ...copy,
  });
  const locations = plan.locations.map((l, priority) => ({
    _id: oid(`${key}:location:${l.code}`),
    workspaceId,
    ...l,
    priority,
  }));
  data.locations.push(...locations);
  data.automations.push({ _id: oid(`${key}:automation`), workspaceId });

  const person = (...roles: Role[]): Person => {
    const user = SEED_USERS.find((u) => u.workspace === plan.slug && roles.includes(u.role));
    if (!user) throw new Error(`No seed user for ${plan.slug}`);
    return { _id: oid(`user:${user.email}`), name: user.name };
  };
  const [operations, stockkeeper] =
    plan.slug === 'tarnwood'
      ? [person('operations'), person('inventory')]
      : [person('owner'), person('owner')];

  plan.stores.forEach((store, position) => {
    const storeId = oid(`${key}:store:${store.slug}`);
    const storeKey = storeId.toHexString();
    const { slug, name, type, currency, timezone, lastSyncAt, shopOpen } = store;
    data.stores.push({
      _id: storeId,
      workspaceId,
      slug,
      name,
      type,
      currency,
      timezone,
      lastSyncAt,
      shopOpen,
      position,
      shippingMinor: store.shippingMinor,
      taxBasisPoints: TAX_BASIS_POINTS,
    });
    for (const channel of store.channels) {
      data.channels.push({
        _id: oid(`${storeKey}:channel:${channel.type}`),
        workspaceId,
        storeId,
        type: channel.type,
        name: channel.name,
      });
    }

    const variants: SeedVariant[] = [];
    for (const entry of store.catalog) {
      const productId = oid(`${storeKey}:product:${entry.sku}`);
      data.products.push({
        _id: productId,
        workspaceId,
        storeId,
        slug: entry.title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        title: entry.title,
        category: entry.category,
        description: entry.description ?? '',
      });
      for (const label of entry.variants ?? [null]) {
        const sku = label ? `${entry.sku}-${label.toUpperCase()}` : `${entry.sku}-STD`;
        const variant = {
          _id: oid(`${storeKey}:variant:${sku}`),
          sku,
          label,
          priceMinor: label === 'Large' ? entry.price + 1200 : entry.price,
        };
        variants.push({ ...variant, title: entry.title });
        data.variants.push({
          ...variant,
          workspaceId,
          storeId,
          productId,
          currency,
          image: entry.description ? `/shop/${sku.toLowerCase()}.webp` : null,
        });
      }
    }

    const customers = Array.from({ length: store.customers }, (_, i) => {
      const label = String(i + 1).padStart(3, '0');
      return {
        _id: oid(`${storeKey}:customer:${label}`),
        workspaceId,
        storeId,
        displayName: `Customer ${label}`,
        emailNormalized: `customer-${label}@${store.slug}.example.test`,
        tags: TAGS.filter(([, every]) => i % every === 2).map(([tag]) => tag),
      };
    });
    data.customers.push(...customers);
    const placed = buildOrders(
      store,
      { workspaceId, storeId },
      variants,
      customers,
      plan.seed + position,
    );
    // An imported store only has what was there at the last sync.
    let orders = placed.filter((order) => !lastSyncAt || order.orderedAt < lastSyncAt);

    // Reserved stock is exactly what open orders still wait for.
    const waiting = new Map<string, number>();
    for (const order of orders) {
      if (order.status !== 'confirmed') continue;
      for (const item of order.items) {
        const id = item.variantId.toHexString();
        waiting.set(id, (waiting.get(id) ?? 0) + item.quantity - item.fulfilledQuantity);
      }
    }
    const rng = random(plan.seed + position + 1000);
    const balances = variants.map((variant, i) => {
      const location =
        store.type === 'imported'
          ? locations.at(-1)
          : locations[locations.length > 2 && i % 4 === 3 ? 1 : 0];
      const reserved = waiting.get(variant._id.toHexString()) ?? 0;
      const reorderPoint = rng.pick([6, 8, 10, 12, 15]);
      // A few fixed problems, so alerts are predictable. The rest is healthy.
      const available =
        i === 3 ? 0 : i % 9 === 5 ? rng.int(1, reorderPoint) : reorderPoint + rng.int(4, 50);
      return {
        _id: oid(`${storeKey}:balance:${variant.sku}`),
        workspaceId,
        storeId,
        variantId: variant._id,
        locationId: (location as (typeof locations)[number])._id,
        onHand: reserved + available,
        reserved,
        reorderPoint,
        lowSince:
          available <= reorderPoint
            ? new Date(REFERENCE_AT.getTime() - rng.int(20, 300) * HOUR)
            : null,
      };
    });
    data.balances.push(...balances);
    if (lastSyncAt) {
      const built = buildIntegration({
        ...{ workspaceId, storeId, storeKey, lastSyncAt, currency, variants, balances, customers },
        storeName: name,
        prefix: store.prefix,
        now: REFERENCE_AT,
        taxBasisPoints: TAX_BASIS_POINTS,
        catalog: store.catalog,
        orders: placed,
        operator: operations,
        oid,
        hex,
      });
      orders = built.orders;
      for (const name of Object.keys(built.seed) as (keyof IntegrationSeed)[]) {
        data[name].push(...built.seed[name]);
      }
    }
    data.orders.push(...orders);
    // The product that ran out last, as the alert for it would have said.
    const out = balances.find((balance) => balance.lowSince && balance.onHand === balance.reserved);
    const missing = variants.find((variant) => variant._id === out?.variantId);
    if (out?.lowSince && missing && store.shopOpen) {
      const { sku, title, label } = missing;
      const alert = lowStockAlert(
        {
          ...{ workspaceId, storeId, key: storeKey, sku, oid, hex },
          title: label ? `${title}, ${label}` : title,
          location: locations.find((place) => place._id === out.locationId)?.name ?? '',
        },
        out,
        out.lowSince,
      );
      data.jobs.push(...alert.jobs);
      data.notifications.push(...alert.notifications);
    }

    const ledger = buildLedger({
      workspaceId,
      storeId,
      imported: store.type === 'imported',
      returns: store.type === 'imported' ? 0 : store.shopOpen ? 7 : 1,
      manualChannelId: oid(`${storeKey}:channel:manual`),
      startedAt: new Date(REFERENCE_AT.getTime() - (store.days + 2) * DAY),
      endedAt: store.lastSyncAt ?? REFERENCE_AT,
      orders,
      balances,
      products: data.products.filter((product) => product.storeId === storeId),
      place: (id) => locations.find((location) => location._id === id)?.name ?? '',
      operations,
      stockkeeper,
      oid,
      int: random(plan.seed + position + 2000).int,
    });
    data.movements.push(...ledger.movements);
    data.reservations.push(...ledger.reservations);
    data.fulfillments.push(...ledger.fulfillments);
    data.payments.push(...ledger.payments);
    data.returns.push(...ledger.returns);
    data.audits.push(...ledger.audits);
    if (store.type === 'native') {
      data.counters.push({
        _id: oid(`${storeKey}:counter`),
        workspaceId,
        storeId,
        prefix: store.prefix,
        orderNumber: 1000 + orders.length,
      });
      const storefront = oid(`${storeKey}:channel:storefront`);
      const events = buildEvents({
        workspaceId,
        storeId,
        orders: orders.filter((order) => order.channelId.equals(storefront)),
        variants,
        currency,
        until: REFERENCE_AT,
        browsing: store.shopOpen ? [3, 6] : [0, 1],
        oid,
        hex,
        rng: random(plan.seed + position + 3000),
      });
      data.sources.push(...events.sources);
      data.trackingEvents.push(...events.trackingEvents);
      data.deliveries.push(...events.deliveries);
    }
    const waitingLongest = orders.find((order) => order.status === 'confirmed');
    if (waitingLongest) {
      data.notes.push({
        _id: oid(`note:${String(waitingLongest._id)}`),
        workspaceId,
        orderId: waitingLongest._id,
        body: 'Customer asked for everything in one parcel. Hold until the shelf is restocked.',
        authorId: operations._id,
        authorName: operations.name,
        at: new Date(waitingLongest.orderedAt.getTime() + 3 * HOUR),
      });
    }
    const trade = customers.find((customer) => customer.tags.includes('trade'));
    if (trade) {
      data.notes.push({
        _id: oid(`note:${String(trade._id)}`),
        workspaceId,
        customerId: trade._id,
        body: 'Orders for a small guest house. Prefers one delivery at the start of the month.',
        authorId: operations._id,
        authorName: operations.name,
        at: new Date(REFERENCE_AT.getTime() - 9 * DAY),
      });
    }
  });
  return workspaceId;
}

/** Builds the whole dataset in memory. No clock, no network, no true randomness. */
export function buildSeed(passwordHash: string): SeedData {
  const data = emptySeed();
  for (const plan of PLANS) addWorkspace(data, plan, plan.slug);
  for (const user of SEED_USERS) {
    const userId = oid(`user:${user.email}`);
    data.users.push({
      _id: userId,
      emailNormalized: user.email,
      displayName: user.name,
      passwordHash: user.email === DEMO_EMAIL ? null : passwordHash,
    });
    data.memberships.push({
      _id: oid(`membership:${user.workspace}:${user.email}`),
      workspaceId: oid(`workspace:${user.workspace}`),
      userId,
      role: user.role,
    });
  }
  return data;
}

/** A private copy of the showcase workspace with one owner, who has no password. */
export function buildDemoCopy(key: string, expiresAt: Date): SeedData {
  const data = emptySeed();
  const plan = PLANS[0] as WorkspacePlan;
  const workspaceId = addWorkspace(data, plan, key, { demoCopy: true, expiresAt });
  const userId = oid(`user:${key}`);
  data.users.push({
    _id: userId,
    emailNormalized: `visitor-${key}@demo.example.test`,
    displayName: 'Demo visitor',
    passwordHash: null,
  });
  data.memberships.push({ _id: oid(`membership:${key}`), workspaceId, userId, role: 'owner' });
  return data;
}
