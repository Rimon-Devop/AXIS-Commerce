import { z } from 'zod';
import { MAX_QUANTITY, MOVEMENT_TYPES } from '@axis/commerce-domain';
import {
  count,
  cursor,
  instant,
  objectId,
  pageLimit,
  paging,
  search,
  slug,
  text,
  version,
} from './common';

export const STOCK_STATES = ['ok', 'low', 'out'] as const;

// Locations
export const locationSchema = z.object({
  id: z.string(),
  version,
  code: z.string(),
  name: z.string(),
  active: z.boolean(),
  units: count,
  skus: count,
});
export const locationsSchema = z.object({ items: z.array(locationSchema) });
export type Locations = z.infer<typeof locationsSchema>;
export type LocationRow = Locations['items'][number];
export const createLocationInput = z.strictObject({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,12}$/, 'Use 2 to 12 letters or numbers.'),
  name: text(60),
});
export const updateLocationInput = z.strictObject({ version, name: text(60), active: z.boolean() });

// Balances
export const inventoryQuery = z.strictObject({
  store: slug,
  q: search,
  location: objectId.optional(),
  state: z.enum(STOCK_STATES).optional(),
  ...paging,
});
export type InventoryQuery = z.infer<typeof inventoryQuery>;
export const inventorySchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      version,
      variantId: z.string(),
      productId: z.string(),
      sku: z.string(),
      product: z.string(),
      variant: z.string().nullable(),
      category: z.string(),
      image: z.string().nullable(),
      location: z.object({ id: z.string(), name: z.string() }),
      onHand: count,
      reserved: count,
      available: count,
      reorderPoint: count,
      state: z.enum(STOCK_STATES),
    }),
  ),
  total: count,
  /** Largest amount among all matches, so every page draws to one scale. */
  scale: count,
});
export type Inventory = z.infer<typeof inventorySchema>;
export type InventoryRow = Inventory['items'][number];

// Ledger
export const movementsQuery = z.strictObject({
  store: slug,
  type: z.enum(MOVEMENT_TYPES).optional(),
  location: objectId.optional(),
  product: objectId.optional(),
  limit: pageLimit,
  cursor,
});
export type MovementsQuery = z.infer<typeof movementsQuery>;
export const movementsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      at: instant,
      type: z.enum(MOVEMENT_TYPES),
      productId: z.string(),
      title: z.string(),
      sku: z.string(),
      location: z.string(),
      onHandChange: z.int(),
      reservedChange: z.int(),
      onHandAfter: count,
      reservedAfter: count,
      order: z.object({ id: z.string(), orderNo: z.string() }).nullable(),
      reason: z.string().nullable(),
      actor: z.string(),
    }),
  ),
  nextCursor: z.string().nullable(),
});
export type Movements = z.infer<typeof movementsSchema>;
export type MovementRow = Movements['items'][number];

/** Rebuilds every balance from the ledger and open reservations. */
export const reconciliationSchema = z.object({
  checked: count,
  mismatches: z.array(
    z.object({
      sku: z.string(),
      location: z.string(),
      onHand: z.int(),
      ledgerOnHand: z.int(),
      reserved: z.int(),
      ledgerReserved: z.int(),
      openReservations: z.int(),
    }),
  ),
});
export type Reconciliation = z.infer<typeof reconciliationSchema>;

// Commands
const quantity = z.int('Use a whole number.').min(1, 'At least 1.').max(MAX_QUANTITY);
const reason = text(200);
export const receiveInput = z.strictObject({
  store: slug,
  variantId: objectId,
  locationId: objectId,
  quantity,
  reason,
});
export type ReceiveInput = z.infer<typeof receiveInput>;
export const adjustInput = z.strictObject({
  balanceId: objectId,
  version,
  change: z
    .int('Use a whole number.')
    .min(-MAX_QUANTITY)
    .max(MAX_QUANTITY)
    .refine((n) => n !== 0, 'Enter a change other than zero.'),
  reason,
});
export type AdjustInput = z.infer<typeof adjustInput>;
export const transferInput = z.strictObject({
  balanceId: objectId,
  version,
  toLocationId: objectId,
  quantity,
  reason,
});
export type TransferInput = z.infer<typeof transferInput>;
export const reorderPointInput = z.strictObject({
  version,
  reorderPoint: z.int('Use a whole number.').min(0).max(MAX_QUANTITY),
});
/** The record a command changed. */
export const recordRef = z.object({ id: z.string() });
