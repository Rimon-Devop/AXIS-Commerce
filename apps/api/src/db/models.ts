import { Schema, model, type InferSchemaType, type Types } from 'mongoose';
import {
  CURRENCIES,
  FULFILLMENT_STATUSES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
} from '@axis/commerce-domain';
import { ROLES } from '@axis/contracts';

const currencies = Object.keys(CURRENCIES);
const options = { timestamps: true, strict: 'throw' } as const;

const id = (ref: string) => ({ type: Schema.Types.ObjectId, ref, required: true }) as const;
const workspaceId = { ...id('Workspace'), immutable: true } as const;
const text = { type: String, required: true, trim: true } as const;
const whole = (min?: number) =>
  ({
    type: Number,
    required: true,
    ...(min === undefined ? {} : { min }),
    validate: { validator: Number.isSafeInteger, message: '{PATH} must be a whole number' },
  }) as const;

// Identity
const userSchema = new Schema(
  {
    emailNormalized: text,
    /** Null for the shared demo account, which cannot sign in with a password. */
    passwordHash: { type: String, default: null },
    displayName: text,
    accountStatus: {
      type: String,
      enum: ['active', 'disabled'],
      default: 'active',
      required: true,
    },
  },
  options,
);
userSchema.index({ emailNormalized: 1 }, { unique: true });

const sessionSchema = new Schema(
  {
    tokenHash: text,
    userId: id('User'),
    demo: { type: Boolean, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  options,
);
sessionSchema.index({ tokenHash: 1 }, { unique: true });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ userId: 1 });

const workspaceSchema = new Schema(
  {
    slug: text,
    name: text,
    demo: { type: Boolean, required: true },
    /** Fixed clock for demo data. Null means real time. */
    referenceAt: { type: Date, default: null },
  },
  options,
);
workspaceSchema.index({ slug: 1 }, { unique: true });

const membershipSchema = new Schema(
  {
    workspaceId,
    userId: id('User'),
    role: { type: String, enum: ROLES, required: true },
    state: { type: String, enum: ['active', 'suspended'], default: 'active', required: true },
  },
  options,
);
membershipSchema.index({ workspaceId: 1, userId: 1 }, { unique: true });
membershipSchema.index({ userId: 1 });

// Commerce. Every document below belongs to exactly one workspace.
const storeSchema = new Schema(
  {
    workspaceId,
    slug: text,
    name: text,
    type: { type: String, enum: ['native', 'imported'], required: true },
    currency: { type: String, enum: currencies, required: true },
    timezone: text,
    position: whole(0),
    /** Imported stores only. Written by the simulator in demo data. */
    lastSyncAt: { type: Date, default: null },
  },
  options,
);
storeSchema.index({ workspaceId: 1, slug: 1 }, { unique: true });

const channelSchema = new Schema(
  {
    workspaceId,
    storeId: id('Store'),
    type: { type: String, enum: ['storefront', 'manual', 'csv', 'simulated'], required: true },
    name: text,
  },
  options,
);
channelSchema.index({ workspaceId: 1, storeId: 1, type: 1 }, { unique: true });

const locationSchema = new Schema(
  { workspaceId, code: text, name: text, active: { type: Boolean, default: true } },
  options,
);
locationSchema.index({ workspaceId: 1, code: 1 }, { unique: true });

const productSchema = new Schema(
  {
    workspaceId,
    storeId: id('Store'),
    slug: text,
    title: text,
    category: text,
    status: { type: String, enum: ['active', 'archived'], default: 'active', required: true },
  },
  options,
);
productSchema.index({ workspaceId: 1, storeId: 1, slug: 1 }, { unique: true });

const variantSchema = new Schema(
  {
    workspaceId,
    storeId: id('Store'),
    productId: id('Product'),
    sku: text,
    /** Null when the product has a single variant. */
    label: { type: String, default: null },
    currency: { type: String, enum: currencies, required: true },
    priceMinor: whole(0),
  },
  options,
);
variantSchema.index({ workspaceId: 1, storeId: 1, sku: 1 }, { unique: true });
variantSchema.index({ workspaceId: 1, productId: 1 });

const balanceSchema = new Schema(
  {
    workspaceId,
    storeId: id('Store'),
    variantId: id('Variant'),
    locationId: id('Location'),
    onHand: whole(0),
    reserved: whole(0),
    reorderPoint: whole(0),
    /** When available stock last fell to the reorder point. Null while healthy. */
    lowSince: { type: Date, default: null },
    version: { ...whole(0), default: 0 },
  },
  { ...options, collection: 'inventoryBalances' },
);
balanceSchema.index({ workspaceId: 1, storeId: 1, variantId: 1, locationId: 1 }, { unique: true });

const customerSchema = new Schema(
  { workspaceId, storeId: id('Store'), displayName: text, emailNormalized: text },
  options,
);
customerSchema.index({ workspaceId: 1, storeId: 1, emailNormalized: 1 }, { unique: true });

const orderItemSchema = new Schema(
  {
    variantId: id('Variant'),
    sku: text,
    title: text,
    quantity: whole(1),
    unitPriceMinor: whole(0),
    lineMinor: whole(0),
    discountMinor: whole(0),
    fulfilledQuantity: whole(0),
  },
  { _id: false, strict: 'throw' },
);

const orderSchema = new Schema(
  {
    workspaceId,
    storeId: id('Store'),
    channelId: id('Channel'),
    customerId: id('Customer'),
    /** Name at the time of the order. */
    customerName: text,
    orderNo: text,
    externalId: { type: String },
    status: { type: String, enum: ORDER_STATUSES, required: true },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, required: true },
    fulfillmentStatus: { type: String, enum: FULFILLMENT_STATUSES, required: true },
    currency: { type: String, enum: currencies, required: true },
    items: {
      type: [orderItemSchema],
      required: true,
      validate: { validator: (v: unknown[]) => v.length > 0 && v.length <= 100 },
    },
    units: whole(1),
    merchandiseMinor: whole(0),
    discountMinor: whole(0),
    shippingMinor: whole(0),
    taxMinor: whole(0),
    totalMinor: whole(0),
    orderedAt: { type: Date, required: true },
    version: { ...whole(0), default: 0 },
  },
  options,
);
orderSchema.index({ workspaceId: 1, storeId: 1, orderNo: 1 }, { unique: true });
orderSchema.index({ workspaceId: 1, storeId: 1, orderedAt: -1, _id: -1 });
orderSchema.index({ workspaceId: 1, storeId: 1, status: 1, fulfillmentStatus: 1, orderedAt: 1 });
orderSchema.index(
  { workspaceId: 1, storeId: 1, channelId: 1, externalId: 1 },
  { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } },
);

export const User = model('User', userSchema);
export const SessionModel = model('Session', sessionSchema);
export const WorkspaceModel = model('Workspace', workspaceSchema);
export const Membership = model('Membership', membershipSchema);
export const StoreModel = model('Store', storeSchema);
export const Channel = model('Channel', channelSchema);
export const Location = model('Location', locationSchema);
export const Product = model('Product', productSchema);
export const Variant = model('Variant', variantSchema);
export const InventoryBalance = model('InventoryBalance', balanceSchema);
export const Customer = model('Customer', customerSchema);
export const Order = model('Order', orderSchema);

type Doc<S> = InferSchemaType<S> & { _id: Types.ObjectId };
export type StoreDoc = Doc<typeof storeSchema>;
export type WorkspaceDoc = Doc<typeof workspaceSchema>;
export type OrderDoc = Doc<typeof orderSchema>;
