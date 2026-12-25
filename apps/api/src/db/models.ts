import { Schema, model, type InferSchemaType, type Types } from 'mongoose';
import {
  BEHAVIOURS,
  BLOCK_REASONS,
  CONSENT_RULES,
  CURRENCIES,
  DELIVERY_STATES,
  EVENT_NAMES,
  FULFILLMENT_STATUSES,
  MOVEMENT_TYPES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  PROVIDERS,
} from '@axis/commerce-domain';
import { ROLES, SHOP_PAGES } from '@axis/contracts';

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
    /** A visitor's private copy. It keeps the slug of its original and is deleted when it expires. */
    demoCopy: { type: Boolean, default: false, required: true },
    expiresAt: { type: Date, default: null },
  },
  options,
);
workspaceSchema.index({ slug: 1 }, { unique: true, partialFilterExpression: { demoCopy: false } });
workspaceSchema.index({ demoCopy: 1, expiresAt: 1 });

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
    /** Flat demo rates for orders made in AXIS. */
    shippingMinor: whole(0),
    taxBasisPoints: whole(0),
    /** Opens the public shop. Never on for imported stores. */
    shopOpen: { type: Boolean, default: false, required: true },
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
  {
    workspaceId,
    code: text,
    name: text,
    active: { type: Boolean, default: true },
    /** Orders take stock from the lowest number first. */
    priority: whole(0),
    version: { ...whole(0), default: 0 },
    /** Raised when stock arrives, so closing a location cannot overlap a delivery. */
    deliveries: { ...whole(0), default: 0 },
  },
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
    description: { type: String, default: '' },
    status: { type: String, enum: ['active', 'archived'], default: 'active', required: true },
    version: { ...whole(0), default: 0 },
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
    /** Path of a picture that ships with the web app. */
    image: { type: String, default: null, match: /^\/shop\/[a-z0-9-]+\.webp$/ },
    status: { type: String, enum: ['active', 'archived'], default: 'active', required: true },
    version: { ...whole(0), default: 0 },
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
  {
    workspaceId,
    storeId: id('Store'),
    displayName: text,
    emailNormalized: text,
    tags: { type: [String], default: [] },
    version: { ...whole(0), default: 0 },
  },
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
    /** Closed after part of the order was sent. The amounts above exclude these units. */
    cancelledQuantity: { ...whole(0), default: 0 },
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
    /** Set on orders made in AXIS, so a draft can be edited. */
    discountPercent: { ...whole(0), default: 0 },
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
orderSchema.index({ workspaceId: 1, customerId: 1, orderedAt: -1, _id: -1 });
orderSchema.index({ workspaceId: 1, storeId: 1, status: 1, fulfillmentStatus: 1, orderedAt: 1 });
orderSchema.index(
  { workspaceId: 1, storeId: 1, channelId: 1, externalId: 1 },
  { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } },
);

// Stock history and order operations
const movementSchema = new Schema(
  {
    workspaceId,
    storeId: id('Store'),
    variantId: id('Variant'),
    locationId: id('Location'),
    type: { type: String, enum: MOVEMENT_TYPES, required: true },
    onHandChange: whole(),
    reservedChange: whole(),
    onHandAfter: whole(0),
    reservedAfter: whole(0),
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
    transferId: { type: Schema.Types.ObjectId, default: null },
    reason: { type: String, default: null },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: text,
    at: { type: Date, required: true },
  },
  { ...options, collection: 'inventoryMovements' },
);
movementSchema.index({ workspaceId: 1, storeId: 1, at: -1, _id: -1 });
movementSchema.index({ workspaceId: 1, variantId: 1, locationId: 1, at: -1, _id: -1 });

/** Stock held for one order line at one location. */
const reservationSchema = new Schema(
  {
    workspaceId,
    storeId: id('Store'),
    orderId: id('Order'),
    variantId: id('Variant'),
    locationId: id('Location'),
    quantity: whole(1),
    fulfilledQuantity: whole(0),
    releasedQuantity: whole(0),
  },
  options,
);
reservationSchema.index(
  { workspaceId: 1, orderId: 1, variantId: 1, locationId: 1 },
  { unique: true },
);
reservationSchema.index({ workspaceId: 1, storeId: 1, variantId: 1, locationId: 1 });

const fulfillmentSchema = new Schema(
  {
    workspaceId,
    orderId: id('Order'),
    items: [
      new Schema(
        { variantId: id('Variant'), title: text, quantity: whole(1) },
        { _id: false, strict: 'throw' },
      ),
    ],
    /** Invented. No carrier is connected. */
    trackingRef: text,
    at: { type: Date, required: true },
  },
  options,
);
fulfillmentSchema.index({ workspaceId: 1, orderId: 1, at: 1 });

const paymentSchema = new Schema(
  {
    workspaceId,
    orderId: id('Order'),
    mode: { type: String, enum: ['simulated'], required: true },
    state: { type: String, enum: ['simulatedPaid', 'voided'], required: true },
    currency: { type: String, enum: currencies, required: true },
    amountMinor: whole(0),
    at: { type: Date, required: true },
  },
  options,
);
paymentSchema.index({ workspaceId: 1, orderId: 1 }, { unique: true });

/** Lets a shopper reopen one order. Only a hash of the token is kept. */
const receiptSchema = new Schema({ workspaceId, orderId: id('Order'), tokenHash: text }, options);
receiptSchema.index({ tokenHash: 1 }, { unique: true });
receiptSchema.index({ workspaceId: 1 });

/** Belongs to an order or to a customer, never to both. */
const noteSchema = new Schema(
  {
    workspaceId,
    orderId: { type: Schema.Types.ObjectId, ref: 'Order' },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer' },
    body: { type: String, required: true, maxlength: 1000 },
    authorId: id('User'),
    authorName: text,
    at: { type: Date, required: true },
  },
  { ...options, collection: 'internalNotes' },
);
noteSchema.pre('validate', function () {
  if (!this.orderId === !this.customerId) {
    this.invalidate('orderId', 'A note needs one subject');
  }
});
noteSchema.index({ workspaceId: 1, orderId: 1, at: -1 });
noteSchema.index({ workspaceId: 1, customerId: 1, at: -1 });

/** Written with every change and never updated or deleted by the application. */
const auditSchema = new Schema(
  {
    workspaceId,
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: text,
    action: text,
    resourceType: {
      type: String,
      enum: ['order', 'product', 'inventory', 'location', 'customer', 'report', 'source'],
      required: true,
    },
    resourceId: { type: Schema.Types.ObjectId, required: true },
    summary: text,
    requestId: { type: String, default: null },
    at: { type: Date, required: true },
  },
  { ...options, collection: 'auditLogs' },
);
auditSchema.index({ workspaceId: 1, resourceType: 1, resourceId: 1, at: -1, _id: -1 });

const counterSchema = new Schema(
  { workspaceId, storeId: id('Store'), prefix: text, orderNumber: whole(0) },
  options,
);
counterSchema.index({ workspaceId: 1, storeId: 1 }, { unique: true });

const commandSchema = new Schema(
  {
    workspaceId,
    key: text,
    /** Hash of the actor, the command and its input. */
    requestHash: text,
    result: { type: String, default: null },
    expiresAt: { type: Date, required: true },
  },
  { ...options, collection: 'idempotencyKeys' },
);
commandSchema.index({ workspaceId: 1, key: 1 }, { unique: true });
commandSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Tracking. Everything here is simulated and stays inside AXIS.
const sourceSchema = new Schema(
  {
    workspaceId,
    storeId: id('Store'),
    provider: { type: String, enum: PROVIDERS, required: true, immutable: true },
    name: text,
    publicId: { ...text, immutable: true },
    events: { type: [{ type: String, enum: EVENT_NAMES }], required: true },
    consent: { type: String, enum: CONSENT_RULES, required: true },
    behaviour: { type: String, enum: BEHAVIOURS, required: true },
    state: { type: String, enum: ['active', 'paused'], default: 'active', required: true },
    version: { ...whole(0), default: 0 },
  },
  { ...options, collection: 'pixelConfigs' },
);
sourceSchema.index({ workspaceId: 1, storeId: 1, name: 1 }, { unique: true });

/** One real occurrence, however many copies of it arrive. */
const trackingEventSchema = new Schema(
  {
    workspaceId,
    storeId: id('Store'),
    name: { type: String, enum: EVENT_NAMES, required: true },
    eventId: text,
    at: { type: Date, required: true },
    test: { type: Boolean, default: false, required: true },
    consent: {
      type: new Schema(
        {
          analytics: { type: Boolean, required: true },
          marketing: { type: Boolean, required: true },
        },
        { _id: false, strict: 'throw' },
      ),
      required: true,
    },
    /** The first few arrivals. The counters below cover all of them. */
    arrivals: [
      new Schema(
        {
          from: { type: String, enum: ['browser', 'server'], required: true },
          at: { type: Date, required: true },
          repeated: { type: Boolean, required: true },
        },
        { _id: false, strict: 'throw' },
      ),
    ],
    repeats: { ...whole(0), default: 0 },
    // Null when the visitor said no. Only the decision is kept then.
    visit: { type: String, default: null },
    page: { type: String, enum: [...SHOP_PAGES, null], default: null },
    items: {
      type: [new Schema({ sku: text, quantity: whole(1) }, { _id: false, strict: 'throw' })],
      default: [],
    },
    currency: { type: String, enum: [...currencies, null], default: null },
    valueMinor: { type: Number, default: null },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
  },
  { ...options, collection: 'trackingEvents' },
);
trackingEventSchema.index({ workspaceId: 1, storeId: 1, name: 1, eventId: 1 }, { unique: true });

/** What one source was given of one event. The unique index allows it once. */
const deliverySchema = new Schema(
  {
    workspaceId,
    storeId: id('Store'),
    sourceId: id('TrackingSource'),
    trackingEventId: id('TrackingEvent'),
    // Copied from the event, so lists and the funnel read one collection.
    name: { type: String, enum: EVENT_NAMES, required: true },
    eventId: text,
    at: { type: Date, required: true },
    test: { type: Boolean, default: false, required: true },
    visit: { type: String, default: null },
    state: { type: String, enum: DELIVERY_STATES, required: true },
    reason: { type: String, enum: [...BLOCK_REASONS, null], default: null },
    attempts: [
      new Schema(
        { at: { type: Date, required: true }, ok: { type: Boolean, required: true }, answer: text },
        { _id: false, strict: 'throw' },
      ),
    ],
    /** Real time, unlike the demo times above. Null unless queued. */
    dueAt: { type: Date, default: null },
    /** Raised by every claim, so two workers never settle the same try. */
    claim: { ...whole(0), default: 0 },
  },
  { ...options, collection: 'eventDeliveries' },
);
deliverySchema.index(
  { workspaceId: 1, storeId: 1, sourceId: 1, name: 1, eventId: 1 },
  { unique: true },
);
deliverySchema.index({ workspaceId: 1, sourceId: 1, at: -1, _id: -1 });
deliverySchema.index({ workspaceId: 1, trackingEventId: 1 });
deliverySchema.index({ dueAt: 1 }, { partialFilterExpression: { state: 'queued' } });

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
export const Movement = model('Movement', movementSchema);
export const Reservation = model('Reservation', reservationSchema);
export const Fulfillment = model('Fulfillment', fulfillmentSchema);
export const Payment = model('Payment', paymentSchema);
export const Receipt = model('Receipt', receiptSchema);
export const Note = model('Note', noteSchema);
export const AuditLog = model('AuditLog', auditSchema);
export const TrackingSource = model('TrackingSource', sourceSchema);
export const TrackingEvent = model('TrackingEvent', trackingEventSchema);
export const EventDelivery = model('EventDelivery', deliverySchema);
export const Counter = model('Counter', counterSchema);
export const Command = model('Command', commandSchema);

type Doc<S> = InferSchemaType<S> & { _id: Types.ObjectId };
export type StoreDoc = Doc<typeof storeSchema>;
export type WorkspaceDoc = Doc<typeof workspaceSchema>;
export type OrderDoc = Doc<typeof orderSchema>;
export type LocationDoc = Doc<typeof locationSchema>;
export type ChannelDoc = Doc<typeof channelSchema>;
export type ProductDoc = Doc<typeof productSchema>;
export type VariantDoc = Doc<typeof variantSchema>;
export type BalanceDoc = Doc<typeof balanceSchema>;
export type CustomerDoc = Doc<typeof customerSchema>;
export type MovementDoc = Doc<typeof movementSchema>;
export type ReservationDoc = Doc<typeof reservationSchema>;
export type FulfillmentDoc = Doc<typeof fulfillmentSchema>;
export type PaymentDoc = Doc<typeof paymentSchema>;
export type ReceiptDoc = Doc<typeof receiptSchema>;
export type NoteDoc = Doc<typeof noteSchema>;
export type AuditDoc = Doc<typeof auditSchema>;
export type TrackingSourceDoc = Doc<typeof sourceSchema>;
export type TrackingEventDoc = Doc<typeof trackingEventSchema>;
export type EventDeliveryDoc = Doc<typeof deliverySchema>;
export type CounterDoc = Doc<typeof counterSchema>;
export type CommandDoc = Doc<typeof commandSchema>;
