import type { Model } from 'mongoose';
import { createIndexes } from '../db/connect';
import {
  AuditLog,
  Automation,
  Channel,
  Command,
  Counter,
  Customer,
  DailySummaryModel,
  EventDelivery,
  Fulfillment,
  ImportRun,
  InboxMessage,
  Integration,
  InventoryBalance,
  Invitation,
  JobModel,
  Location,
  Membership,
  Movement,
  Note,
  Notification,
  Order,
  Payment,
  Product,
  Receipt,
  Reservation,
  ReturnModel,
  SessionModel,
  ShopRecord,
  StoreModel,
  SyncRunModel,
  TrackingEvent,
  TrackingSource,
  User,
  Variant,
  WorkspaceModel,
} from '../db/models';
import type { SeedData } from './data';

const MODELS: Record<keyof SeedData, unknown> = {
  users: User,
  workspaces: WorkspaceModel,
  memberships: Membership,
  stores: StoreModel,
  channels: Channel,
  locations: Location,
  products: Product,
  variants: Variant,
  balances: InventoryBalance,
  customers: Customer,
  orders: Order,
  movements: Movement,
  reservations: Reservation,
  fulfillments: Fulfillment,
  payments: Payment,
  returns: ReturnModel,
  audits: AuditLog,
  notes: Note,
  counters: Counter,
  sources: TrackingSource,
  trackingEvents: TrackingEvent,
  deliveries: EventDelivery,
  automations: Automation,
  integrations: Integration,
  shopRecords: ShopRecord,
  jobs: JobModel,
  syncRuns: SyncRunModel,
  inbox: InboxMessage,
  notifications: Notification,
};

/** Replaces the seeded collections. Callers decide whether that is allowed. */
export async function loadSeed(data: SeedData): Promise<Record<string, number>> {
  await SessionModel.deleteMany({});
  await Command.deleteMany({});
  await Invitation.deleteMany({});
  await Receipt.deleteMany({});
  await ImportRun.deleteMany({});
  await DailySummaryModel.deleteMany({});
  for (const model of Object.values(MODELS) as Model<unknown>[]) await model.deleteMany({});
  // Unique rules hold from the first row on.
  await createIndexes();
  return insertSeed(data);
}

/** Fills a database that nobody has used yet, wherever it runs. Never deletes anything. */
export async function loadFirstSeed(data: SeedData): Promise<Record<string, number>> {
  const used = await Promise.all([User.exists({}), WorkspaceModel.exists({}), Order.exists({})]);
  if (used.some(Boolean)) throw new Error('This database already holds data. Nothing was changed.');
  await createIndexes();
  return insertSeed(data);
}

/**
 * Fills a database at the start of the app if nobody has used it. An interrupted
 * fill is reported, because half the data would look like wrong figures.
 */
export async function fillWhenEmpty(build: () => Promise<SeedData>): Promise<boolean> {
  if (!(await User.exists({}))) {
    await loadFirstSeed(await build());
    return true;
  }
  const last = Object.values(MODELS).at(-1) as Model<unknown>;
  if (await last.exists({})) return false;
  throw new Error('The first fill of this database was interrupted. Delete it and start again.');
}

/** Adds rows without touching what is there. Goes through the schemas, so bad data fails loudly. */
export async function insertSeed(data: SeedData): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const key of Object.keys(MODELS) as (keyof SeedData)[]) {
    const collection = MODELS[key] as Model<unknown>;
    // In parts, so a small processor can answer other requests in between.
    for (let from = 0; from < data[key].length; from += 100) {
      await collection.insertMany(data[key].slice(from, from + 100), { ordered: true });
    }
    counts[key] = data[key].length;
  }
  return counts;
}
