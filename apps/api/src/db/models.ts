import { Schema, model, type InferSchemaType, type Types } from 'mongoose';
import {
  BEHAVIOURS,
  BLOCK_REASONS,
  CONSENT_RULES,
  CURRENCIES,
  DELIVERY_STATES,
  ERROR_CATEGORIES,
  EVENT_NAMES,
  FULFILLMENT_STATUSES,
  JOB_STATES,
  JOB_TYPES,
  MOVEMENT_TYPES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  RETURN_REASONS,
  RETURN_STATUSES,
  PROVIDERS,
} from '@axis/commerce-domain';
import {
  IMPORT_STATES,
  INBOX_OUTCOMES,
  PERMISSIONS,
  ROLES,
  SHOP_ANSWERS,
  SHOP_PAGES,
  SYNC_INTERVALS,
} from '@axis/contracts';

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
    /** Set on a finished copy that waits for its visitor: the version of the app that made it. */
    spare: { type: String, default: null },
    version: { ...whole(0), default: 0 },
    /** Raised by every change to the team, so two owners cannot remove each other at once. */
    teamVersion: { ...whole(0), default: 0 },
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
    /** The store this person wants to see first. */
    defaultStoreId: { type: Schema.Types.ObjectId, ref: 'Store', default: null },
    version: { ...whole(0), default: 0 },
  },
  options,
);
membershipSchema.index({ workspaceId: 1, userId: 1 }, { unique: true });
membershipSchema.index({ userId: 1 });

/** The link itself is never stored. It is derived from the ID and the server's secret. */
const invitationSchema = new Schema(
  {
    workspaceId,
    email: text,
    role: { type: String, enum: ROLES, required: true },
    state: { type: String, enum: ['open', 'used', 'withdrawn'], default: 'open', required: true },
    invitedBy: text,
    invitedById: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    /** Real time, also in demo data. */
    expiresAt: { type: Date, required: true },
  },
  options,
);
invitationSchema.index({ workspaceId: 1, state: 1, email: 1 });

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
    version: { ...whole(0), default: 0 },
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
    /** Changed only when a return is completed. The amount is after discount. */
    returnedQuantity: { ...whole(0), default: 0 },
    returnedMinor: { ...whole(0), default: 0 },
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
    /** Goods of completed returns after discount, and the same with their tax. */
    returnedMinor: { ...whole(0), default: 0 },
    refundedMinor: { ...whole(0), default: 0 },
    orderedAt: { type: Date, required: true },
    // Imported orders only: what the other shop said last, so older news never wins.
    sourceStatus: { type: String, default: null },
    sourceUpdatedAt: { type: Date, default: null },
    sourceHash: { type: String, default: null },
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

const counted = {
  type: Number,
  default: null,
  min: 0,
  validate: (value: unknown) => value === null || Number.isInteger(value),
};
const returnSchema = new Schema(
  {
    workspaceId,
    storeId: id('Store'),
    orderId: id('Order'),
    returnNo: text,
    status: { type: String, enum: RETURN_STATUSES, required: true },
    reason: { type: String, enum: RETURN_REASONS, required: true },
    note: { type: String, default: null, maxlength: 500 },
    /** No payment service is connected. */
    mode: { type: String, enum: ['simulated'], required: true },
    items: {
      type: [
        new Schema(
          {
            variantId: id('Variant'),
            sku: text,
            title: text,
            quantity: whole(1),
            /** Null until the goods have arrived. Together they are the quantity. */
            restocked: counted,
            damaged: counted,
            /** After discount. Set when the return is completed. */
            amountMinor: { ...whole(0), default: 0 },
          },
          { _id: false, strict: 'throw' },
        ),
      ],
      required: true,
      validate: { validator: (v: unknown[]) => v.length > 0 && v.length <= 100 },
    },
    units: whole(1),
    locationId: { type: Schema.Types.ObjectId, ref: 'Location', default: null },
    goodsMinor: { ...whole(0), default: 0 },
    taxMinor: { ...whole(0), default: 0 },
    requestedAt: { type: Date, required: true },
    version: { ...whole(0), default: 0 },
  },
  options,
);
returnSchema.index({ workspaceId: 1, storeId: 1, returnNo: 1 }, { unique: true });
returnSchema.index({ workspaceId: 1, storeId: 1, status: 1, requestedAt: -1, _id: -1 });
returnSchema.index({ workspaceId: 1, orderId: 1 });

export const AUDITED = [
  'order',
  'return',
  'product',
  'inventory',
  'location',
  'customer',
  'report',
  'source',
  'integration',
  'import',
  'automation',
  'job',
  'workspace',
  'store',
  'member',
  'invitation',
] as const;
/** Written with every change and never updated or deleted by the application. */
const auditSchema = new Schema(
  {
    workspaceId,
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: text,
    action: text,
    resourceType: {
      type: String,
      enum: AUDITED,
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
auditSchema.index({ workspaceId: 1, at: -1, _id: -1 });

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

// Integrations and background work
const optionalId = { type: Schema.Types.ObjectId, default: null } as const;
const moment = { type: Date, default: null } as const;
const problem = new Schema(
  {
    category: { type: String, enum: ERROR_CATEGORIES, required: true },
    message: text,
    at: { type: Date, required: true },
  },
  { _id: false, strict: 'throw' },
);

/** A connection to another shop. Only a simulated one exists, and no secret is stored. */
const integrationSchema = new Schema(
  {
    workspaceId,
    storeId: id('Store'),
    provider: { type: String, enum: ['woocommerce'], required: true, immutable: true },
    mode: { type: String, enum: ['simulated'], required: true, immutable: true },
    /** Part of the webhook address. It names the integration without saying whose it is. */
    ref: { ...text, immutable: true },
    name: text,
    /** Put in front of the other shop's order numbers. */
    orderPrefix: text,
    state: { type: String, enum: ['active', 'paused'], default: 'active', required: true },
    answer: { type: String, enum: SHOP_ANSWERS, default: 'accept', required: true },
    everyMinutes: { type: Number, enum: SYNC_INTERVALS, default: 0, required: true },
    /** Real time, unlike the demo times below. */
    nextSyncAt: moment,
    /** Orders changed up to here have been read completely. */
    cursorAt: moment,
    lastEventAt: moment,
    problem: { type: problem, default: null },
    /** The one sync that may be open at a time. */
    openJobId: optionalId,
    version: { ...whole(0), default: 0 },
  },
  options,
);
integrationSchema.index({ ref: 1 }, { unique: true });
integrationSchema.index({ workspaceId: 1, storeId: 1 }, { unique: true });
integrationSchema.index({ nextSyncAt: 1 });

/** Every webhook that was accepted, once per delivery ID. */
const inboxSchema = new Schema(
  {
    workspaceId,
    integrationId: id('Integration'),
    jobId: optionalId,
    topic: text,
    deliveryId: text,
    receivedAt: { type: Date, required: true },
    repeats: { ...whole(0), default: 0 },
    outcome: { type: String, enum: INBOX_OUTCOMES, default: 'waiting', required: true },
    /** Only the fields AXIS uses. Name and email are removed once processed. */
    payload: { type: Schema.Types.Mixed, required: true },
    orderNumber: { type: String, default: null },
  },
  { ...options, collection: 'webhookInbox', minimize: false },
);
inboxSchema.index({ workspaceId: 1, integrationId: 1, deliveryId: 1 }, { unique: true });
inboxSchema.index({ workspaceId: 1, integrationId: 1, receivedAt: -1, _id: -1 });

const syncRunSchema = new Schema(
  {
    workspaceId,
    integrationId: id('Integration'),
    jobId: id('Job'),
    state: { type: String, enum: ['running', 'succeeded', 'failed'], required: true },
    startedBy: text,
    startedAt: { type: Date, required: true },
    endedAt: moment,
    pages: { ...whole(0), default: 0 },
    seen: { ...whole(0), default: 0 },
    created: { ...whole(0), default: 0 },
    updated: { ...whole(0), default: 0 },
    unchanged: { ...whole(0), default: 0 },
    rejected: { ...whole(0), default: 0 },
    issues: { type: [String], default: [] },
  },
  { ...options, collection: 'syncRuns' },
);
syncRunSchema.index({ workspaceId: 1, jobId: 1 }, { unique: true });
syncRunSchema.index({ workspaceId: 1, integrationId: 1, startedAt: -1, _id: -1 });

/** One piece of background work. The key makes sure it exists once. */
const jobSchema = new Schema(
  {
    workspaceId,
    type: { type: String, enum: JOB_TYPES, required: true, immutable: true },
    key: { ...text, immutable: true },
    title: text,
    /** What it is about: an inbox message, a run, an import or a stock balance. */
    subjectId: optionalId,
    integrationId: optionalId,
    /** Follows one piece of work from the request that caused it into the log. */
    correlationId: { ...text, immutable: true },
    state: { type: String, enum: JOB_STATES, default: 'queued', required: true },
    at: { type: Date, required: true },
    limit: whole(1),
    attempts: [
      new Schema(
        {
          at: { type: Date, required: true },
          ok: { type: Boolean, default: null },
          ms: { type: Number, default: null },
          category: { type: String, enum: [...ERROR_CATEGORIES, null], default: null },
          message: { type: String, default: null },
        },
        { _id: false, strict: 'throw' },
      ),
    ],
    result: { type: String, default: null },
    // Real time. The first is null unless it waits, the second unless it runs.
    dueAt: moment,
    leaseUntil: moment,
    workerId: { type: String, default: null },
    /** Raised by every claim, so a worker that lost its lease can change nothing. */
    claim: { ...whole(0), default: 0 },
  },
  options,
);
jobSchema.index({ workspaceId: 1, key: 1 }, { unique: true });
jobSchema.index({ workspaceId: 1, at: -1, _id: -1 });
jobSchema.index({ workspaceId: 1, integrationId: 1, state: 1 });
jobSchema.index({ dueAt: 1 }, { partialFilterExpression: { dueAt: { $type: 'date' } } });
jobSchema.index({ leaseUntil: 1 }, { partialFilterExpression: { leaseUntil: { $type: 'date' } } });

const notificationSchema = new Schema(
  {
    workspaceId,
    /** One alert per problem, however often it is noticed. */
    key: { ...text, immutable: true },
    severity: { type: String, enum: ['critical', 'warning', 'info'], required: true },
    title: text,
    body: text,
    at: { type: Date, required: true },
    /** Only people with this permission see it. */
    audience: { type: String, enum: PERMISSIONS, required: true },
    target: {
      type: new Schema(
        { kind: { type: String, enum: ['job', 'inventory', 'summary'], required: true }, id: text },
        { _id: false, strict: 'throw' },
      ),
      required: true,
    },
    storeId: optionalId,
    readBy: { type: [Schema.Types.ObjectId], default: [] },
  },
  options,
);
notificationSchema.index({ workspaceId: 1, key: 1 }, { unique: true });
notificationSchema.index({ workspaceId: 1, at: -1, _id: -1 });

const automationSchema = new Schema(
  {
    workspaceId,
    lowStock: { type: Boolean, default: true, required: true },
    dailySummary: { type: Boolean, default: true, required: true },
    version: { ...whole(0), default: 0 },
  },
  options,
);
automationSchema.index({ workspaceId: 1 }, { unique: true });

const dailySummarySchema = new Schema(
  {
    workspaceId,
    day: text,
    at: { type: Date, required: true },
    stores: [
      new Schema(
        {
          name: text,
          currency: { type: String, enum: currencies, required: true },
          orderCount: whole(0),
          netSalesMinor: whole(0),
          open: whole(0),
          late: whole(0),
          low: whole(0),
          out: whole(0),
        },
        { _id: false, strict: 'throw' },
      ),
    ],
    stoppedJobs: whole(0),
  },
  { ...options, collection: 'dailySummaries' },
);
dailySummarySchema.index({ workspaceId: 1, day: 1 }, { unique: true });

/** An uploaded order file. Its rows are deleted once they are imported or a day later. */
const importSchema = new Schema(
  {
    workspaceId,
    storeId: id('Store'),
    file: text,
    state: { type: String, enum: IMPORT_STATES, default: 'uploaded', required: true },
    startedBy: text,
    at: { type: Date, required: true },
    headers: { type: [String], required: true },
    rowCount: whole(1),
    rows: {
      type: [new Schema({ line: whole(1), cells: [String] }, { _id: false, strict: 'throw' })],
      default: [],
    },
    mapping: { type: Schema.Types.Mixed, default: {} },
    check: { type: Schema.Types.Mixed, default: null },
    problems: {
      type: [
        new Schema(
          { line: whole(0), order: { type: String, default: '' }, message: text },
          { _id: false, strict: 'throw' },
        ),
      ],
      default: [],
    },
    problemCount: { ...whole(0), default: 0 },
    /** What will be saved, fixed when the import is confirmed. */
    orders: { type: [Schema.Types.Mixed], default: [] },
    /** Orders before this one are done, so a restart carries on here. */
    next: { ...whole(0), default: 0 },
    created: { ...whole(0), default: 0 },
    skipped: { ...whole(0), default: 0 },
    failed: { ...whole(0), default: 0 },
    jobId: optionalId,
    /** Real time. Null once confirmed. */
    expiresAt: moment,
    version: { ...whole(0), default: 0 },
  },
  { ...options, collection: 'importRuns', minimize: false },
);
importSchema.index({ workspaceId: 1, storeId: 1, at: -1, _id: -1 });
importSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/**
 * The other shop's own records, in its own format. This stands in for a
 * server elsewhere, so only the simulator reads or writes it.
 */
const shopRecordSchema = new Schema(
  {
    workspaceId,
    integrationId: id('Integration'),
    kind: { type: String, enum: ['order', 'product'], required: true },
    number: whole(1),
    modifiedAt: { type: Date, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
  },
  { ...options, collection: 'simulatedShopRecords', minimize: false },
);
shopRecordSchema.index({ workspaceId: 1, integrationId: 1, kind: 1, number: 1 }, { unique: true });
shopRecordSchema.index({ workspaceId: 1, integrationId: 1, kind: 1, modifiedAt: 1, number: 1 });

/** Which background workers are alive. Belongs to no workspace. */
const workerSchema = new Schema(
  { workerId: text, seenAt: { type: Date, required: true }, stoppedAt: moment },
  options,
);
workerSchema.index({ workerId: 1 }, { unique: true });
workerSchema.index({ seenAt: 1 }, { expireAfterSeconds: 86_400 });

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
export const ReturnModel = model('Return', returnSchema);
export const Payment = model('Payment', paymentSchema);
export const Receipt = model('Receipt', receiptSchema);
export const Note = model('Note', noteSchema);
export const Invitation = model('Invitation', invitationSchema);
export const AuditLog = model('AuditLog', auditSchema);
export const TrackingSource = model('TrackingSource', sourceSchema);
export const TrackingEvent = model('TrackingEvent', trackingEventSchema);
export const EventDelivery = model('EventDelivery', deliverySchema);
export const Integration = model('Integration', integrationSchema);
export const InboxMessage = model('InboxMessage', inboxSchema);
export const SyncRunModel = model('SyncRun', syncRunSchema);
export const JobModel = model('Job', jobSchema);
export const Notification = model('Notification', notificationSchema);
export const Automation = model('Automation', automationSchema);
export const DailySummaryModel = model('DailySummary', dailySummarySchema);
export const ImportRun = model('ImportRun', importSchema);
export const ShopRecord = model('ShopRecord', shopRecordSchema);
export const WorkerModel = model('Worker', workerSchema);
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
export type ReturnDoc = Doc<typeof returnSchema>;
export type PaymentDoc = Doc<typeof paymentSchema>;
export type ReceiptDoc = Doc<typeof receiptSchema>;
export type NoteDoc = Doc<typeof noteSchema>;
export type MembershipDoc = Doc<typeof membershipSchema>;
export type InvitationDoc = Doc<typeof invitationSchema>;
export type AuditDoc = Doc<typeof auditSchema>;
export type TrackingSourceDoc = Doc<typeof sourceSchema>;
export type TrackingEventDoc = Doc<typeof trackingEventSchema>;
export type EventDeliveryDoc = Doc<typeof deliverySchema>;
export type IntegrationDoc = Doc<typeof integrationSchema>;
export type InboxDoc = Doc<typeof inboxSchema>;
export type SyncRunDoc = Doc<typeof syncRunSchema>;
export type JobDoc = Doc<typeof jobSchema>;
export type NotificationDoc = Doc<typeof notificationSchema>;
export type AutomationDoc = Doc<typeof automationSchema>;
export type DailySummaryDoc = Doc<typeof dailySummarySchema>;
export type ImportDoc = Doc<typeof importSchema>;
export type ShopRecordDoc = Doc<typeof shopRecordSchema>;
export type CounterDoc = Doc<typeof counterSchema>;
export type CommandDoc = Doc<typeof commandSchema>;
