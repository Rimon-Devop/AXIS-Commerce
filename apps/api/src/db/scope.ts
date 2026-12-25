import type { ClientSession, Model, PipelineStage, Types } from 'mongoose';
import type { Permission, Role } from '@axis/contracts';
import {
  AuditLog,
  Invitation,
  Channel,
  Command,
  Counter,
  Customer,
  EventDelivery,
  Fulfillment,
  InventoryBalance,
  Location,
  Membership,
  Movement,
  Note,
  Order,
  Payment,
  Product,
  Receipt,
  Reservation,
  ReturnModel,
  StoreModel,
  TrackingEvent,
  TrackingSource,
  Variant,
  Automation,
  DailySummaryModel,
  ImportRun,
  InboxMessage,
  Integration,
  JobModel,
  Notification,
  ShopRecord,
  SyncRunModel,
  type AutomationDoc,
  type DailySummaryDoc,
  type ImportDoc,
  type InboxDoc,
  type IntegrationDoc,
  type JobDoc,
  type NotificationDoc,
  type ShopRecordDoc,
  type SyncRunDoc,
  type AuditDoc,
  type InvitationDoc,
  type BalanceDoc,
  type ChannelDoc,
  type CommandDoc,
  type CounterDoc,
  type CustomerDoc,
  type EventDeliveryDoc,
  type FulfillmentDoc,
  type LocationDoc,
  type MembershipDoc,
  type MovementDoc,
  type NoteDoc,
  type OrderDoc,
  type PaymentDoc,
  type ProductDoc,
  type ReceiptDoc,
  type ReservationDoc,
  type ReturnDoc,
  type StoreDoc,
  type TrackingEventDoc,
  type TrackingSourceDoc,
  type VariantDoc,
  type WorkspaceDoc,
} from './models';

/** Everything that belongs to one workspace. */
export const TENANT_MODELS = {
  AuditLog,
  Invitation,
  Channel,
  Command,
  Counter,
  Customer,
  EventDelivery,
  Fulfillment,
  InventoryBalance,
  Location,
  Membership,
  Movement,
  Note,
  Order,
  Payment,
  Product,
  Receipt,
  Reservation,
  Return: ReturnModel,
  Store: StoreModel,
  TrackingEvent,
  TrackingSource,
  Variant,
  Automation,
  DailySummary: DailySummaryModel,
  ImportRun,
  InboxMessage,
  Integration,
  Job: JobModel,
  Notification,
  ShopRecord,
  SyncRun: SyncRunModel,
} as const;
type TenantModel = keyof typeof TENANT_MODELS;

interface Docs {
  AuditLog: AuditDoc;
  Invitation: InvitationDoc;
  Channel: ChannelDoc;
  Command: CommandDoc;
  Counter: CounterDoc;
  Customer: CustomerDoc;
  EventDelivery: EventDeliveryDoc;
  Fulfillment: FulfillmentDoc;
  InventoryBalance: BalanceDoc;
  Location: LocationDoc;
  Membership: MembershipDoc;
  Movement: MovementDoc;
  Note: NoteDoc;
  Order: OrderDoc;
  Payment: PaymentDoc;
  Product: ProductDoc;
  Receipt: ReceiptDoc;
  Reservation: ReservationDoc;
  Return: ReturnDoc;
  Store: StoreDoc;
  TrackingEvent: TrackingEventDoc;
  TrackingSource: TrackingSourceDoc;
  Variant: VariantDoc;
  Automation: AutomationDoc;
  DailySummary: DailySummaryDoc;
  ImportRun: ImportDoc;
  InboxMessage: InboxDoc;
  Integration: IntegrationDoc;
  Job: JobDoc;
  Notification: NotificationDoc;
  ShopRecord: ShopRecordDoc;
  SyncRun: SyncRunDoc;
}

type Fields = Record<string, unknown> & { workspaceId?: never };
interface Update {
  $set?: Fields;
  $inc?: Record<string, number>;
}
type AnyModel = Model<Record<string, unknown>>;
const modelFor = (name: TenantModel) => TENANT_MODELS[name] as unknown as AnyModel;

export interface Actor {
  /** Null for the public shop, which acts for nobody in the workspace. */
  id: string | null;
  name: string;
  requestId: string;
}

/**
 * The only way services reach workspace data. It is created from a verified
 * membership and puts the workspace on every read and write, so an operation
 * without a tenant boundary cannot be written by accident.
 */
export class WorkspaceScope {
  constructor(
    readonly workspace: WorkspaceDoc,
    readonly role: Role,
    readonly permissions: ReadonlySet<Permission>,
    readonly actor: Actor,
  ) {}

  get workspaceId(): Types.ObjectId {
    return this.workspace._id;
  }

  now(): Date {
    return this.workspace.referenceAt ?? new Date();
  }

  /**
   * The demo clock stands still, but tracking events need an order in time. For
   * them it runs on from the moment the workspace was made, for six hours at most.
   */
  eventTime(): Date {
    if (!this.workspace.referenceAt) return new Date();
    const { createdAt } = this.workspace as WorkspaceDoc & { createdAt?: Date };
    const passed = createdAt ? Date.now() - createdAt.getTime() : 0;
    return new Date(this.now().getTime() + Math.min(Math.max(passed, 0), 6 * 3_600_000));
  }

  stores(): Promise<StoreDoc[]> {
    return this.find('Store', {}, { sort: { position: 1, slug: 1 } });
  }

  find<N extends TenantModel>(
    name: N,
    filter: Fields,
    options: { sort?: Record<string, 1 | -1>; limit?: number; tx?: ClientSession } = {},
  ): Promise<Docs[N][]> {
    return modelFor(name)
      .find({ ...filter, workspaceId: this.workspaceId })
      .sort(options.sort ?? { _id: 1 })
      .limit(options.limit ?? 1000)
      .session(options.tx ?? null)
      .lean<Docs[N][]>()
      .exec();
  }

  findOne<N extends TenantModel>(
    name: N,
    filter: Fields,
    tx?: ClientSession,
  ): Promise<Docs[N] | null> {
    return modelFor(name)
      .findOne({ ...filter, workspaceId: this.workspaceId })
      .session(tx ?? null)
      .lean<Docs[N]>()
      .exec();
  }

  count(name: TenantModel, filter: Fields): Promise<number> {
    return modelFor(name)
      .countDocuments({ ...filter, workspaceId: this.workspaceId })
      .exec();
  }

  /** Validated by the schema. Writes need a transaction, so they cannot be half done. */
  async insert(name: TenantModel, rows: Fields[], tx: ClientSession): Promise<Types.ObjectId[]> {
    const ids: Types.ObjectId[] = [];
    // One by one, because a bulk error does not say which unique field was taken.
    for (const row of rows) {
      const Tenant = modelFor(name);
      const document = new Tenant({ ...row, workspaceId: this.workspaceId });
      await document.save({ session: tx });
      ids.push(document._id as Types.ObjectId);
    }
    return ids;
  }

  /** Changes one matching document and returns it, or null when none matched. */
  update<N extends TenantModel>(
    name: N,
    filter: Fields,
    change: Update,
    tx: ClientSession,
  ): Promise<Docs[N] | null> {
    return modelFor(name)
      .findOneAndUpdate({ ...filter, workspaceId: this.workspaceId }, change, {
        session: tx,
        returnDocument: 'after',
        runValidators: true,
      })
      .lean<Docs[N]>()
      .exec();
  }

  aggregate<T>(name: TenantModel, match: Fields, stages: PipelineStage[]): Promise<T[]> {
    return TENANT_MODELS[name]
      .aggregate<T>([{ $match: { ...match, workspaceId: this.workspaceId } }, ...stages])
      .option({ maxTimeMS: 10_000 })
      .exec();
  }

  /** Joins every document that points back to this one, inside the workspace. */
  joinMany(
    name: TenantModel,
    foreignField: string,
    as: string,
    match: Fields = {},
  ): PipelineStage.Lookup {
    return {
      $lookup: {
        from: TENANT_MODELS[name].collection.name,
        localField: '_id',
        foreignField,
        pipeline: [{ $match: { ...match, workspaceId: this.workspaceId } }],
        as,
      },
    };
  }

  /** Joins one related document, still inside the workspace. */
  join(name: TenantModel, localField: string, as: string): PipelineStage.FacetPipelineStage[] {
    return [
      {
        $lookup: {
          from: TENANT_MODELS[name].collection.name,
          localField,
          foreignField: '_id',
          pipeline: [{ $match: { workspaceId: this.workspaceId } }],
          as,
        },
      },
      { $unwind: `$${as}` },
    ];
  }
}

/** For work nobody in the workspace asked for, such as the public shop. It holds no permission. */
export const systemScope = (workspace: WorkspaceDoc, name: string, requestId: string) =>
  new WorkspaceScope(workspace, 'viewer', new Set(), { id: null, name, requestId });
