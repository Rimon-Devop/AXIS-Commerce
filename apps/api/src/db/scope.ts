import type { ClientSession, Model, PipelineStage, Types } from 'mongoose';
import type { Permission, Role } from '@axis/contracts';
import {
  AuditLog,
  Channel,
  Command,
  Counter,
  Customer,
  Fulfillment,
  InventoryBalance,
  Location,
  Movement,
  Note,
  Order,
  Payment,
  Product,
  Receipt,
  Reservation,
  StoreModel,
  Variant,
  type AuditDoc,
  type BalanceDoc,
  type ChannelDoc,
  type CommandDoc,
  type CounterDoc,
  type CustomerDoc,
  type FulfillmentDoc,
  type LocationDoc,
  type MovementDoc,
  type NoteDoc,
  type OrderDoc,
  type PaymentDoc,
  type ProductDoc,
  type ReceiptDoc,
  type ReservationDoc,
  type StoreDoc,
  type VariantDoc,
  type WorkspaceDoc,
} from './models';

/** Everything that belongs to one workspace. */
export const TENANT_MODELS = {
  AuditLog,
  Channel,
  Command,
  Counter,
  Customer,
  Fulfillment,
  InventoryBalance,
  Location,
  Movement,
  Note,
  Order,
  Payment,
  Product,
  Receipt,
  Reservation,
  Store: StoreModel,
  Variant,
} as const;
type TenantModel = keyof typeof TENANT_MODELS;

interface Docs {
  AuditLog: AuditDoc;
  Channel: ChannelDoc;
  Command: CommandDoc;
  Counter: CounterDoc;
  Customer: CustomerDoc;
  Fulfillment: FulfillmentDoc;
  InventoryBalance: BalanceDoc;
  Location: LocationDoc;
  Movement: MovementDoc;
  Note: NoteDoc;
  Order: OrderDoc;
  Payment: PaymentDoc;
  Product: ProductDoc;
  Receipt: ReceiptDoc;
  Reservation: ReservationDoc;
  Store: StoreDoc;
  Variant: VariantDoc;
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
