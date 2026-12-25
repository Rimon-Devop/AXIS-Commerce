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

/** Adds rows without touching what is there. Goes through the schemas, so bad data fails loudly. */
export async function insertSeed(data: SeedData): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const key of Object.keys(MODELS) as (keyof SeedData)[]) {
    const collection = MODELS[key] as Model<unknown>;
    await collection.insertMany(data[key], { ordered: true });
    counts[key] = data[key].length;
  }
  return counts;
}
