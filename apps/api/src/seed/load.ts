import type { Model } from 'mongoose';
import { createIndexes } from '../db/connect';
import {
  AuditLog,
  Channel,
  Command,
  Counter,
  Customer,
  Fulfillment,
  InventoryBalance,
  Location,
  Membership,
  Movement,
  Note,
  Order,
  Payment,
  Product,
  Reservation,
  SessionModel,
  StoreModel,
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
  audits: AuditLog,
  notes: Note,
  counters: Counter,
};

/** Replaces the seeded collections. Callers decide whether that is allowed. */
export async function loadSeed(data: SeedData): Promise<Record<string, number>> {
  await SessionModel.deleteMany({});
  await Command.deleteMany({});
  const counts: Record<string, number> = {};
  for (const key of Object.keys(MODELS) as (keyof SeedData)[]) {
    const collection = MODELS[key] as Model<unknown>;
    await collection.deleteMany({});
    // Goes through the schemas, so invalid seed data fails loudly.
    await collection.insertMany(data[key], { ordered: true });
    counts[key] = data[key].length;
  }
  await createIndexes();
  return counts;
}
