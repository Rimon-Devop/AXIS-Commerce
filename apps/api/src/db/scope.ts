import type { PipelineStage, Types } from 'mongoose';
import type { Permission, Role } from '@axis/contracts';
import {
  Channel,
  Customer,
  InventoryBalance,
  Location,
  Order,
  Product,
  StoreModel,
  Variant,
  type StoreDoc,
  type WorkspaceDoc,
} from './models';

const TENANT_MODELS = {
  Channel,
  Customer,
  InventoryBalance,
  Location,
  Order,
  Product,
  Store: StoreModel,
  Variant,
} as const;
type TenantModel = keyof typeof TENANT_MODELS;

type Filter = Record<string, unknown> & { workspaceId?: never };

/**
 * The only way services read workspace data. It is created from a verified
 * membership and puts the workspace on every query, so a query without a
 * tenant boundary cannot be written by accident.
 */
export class WorkspaceScope {
  constructor(
    readonly workspace: WorkspaceDoc,
    readonly role: Role,
    readonly permissions: ReadonlySet<Permission>,
  ) {}

  get workspaceId(): Types.ObjectId {
    return this.workspace._id;
  }

  now(): Date {
    return this.workspace.referenceAt ?? new Date();
  }

  stores(): Promise<StoreDoc[]> {
    return StoreModel.find({ workspaceId: this.workspaceId })
      .sort({ position: 1, slug: 1 })
      .lean<StoreDoc[]>()
      .exec();
  }

  store(slug: string): Promise<StoreDoc | null> {
    return StoreModel.findOne({ workspaceId: this.workspaceId, slug }).lean<StoreDoc>().exec();
  }

  aggregate<T>(name: TenantModel, match: Filter, stages: PipelineStage[]): Promise<T[]> {
    return TENANT_MODELS[name]
      .aggregate<T>([{ $match: { ...match, workspaceId: this.workspaceId } }, ...stages])
      .option({ maxTimeMS: 10_000 })
      .exec();
  }

  /** Joins one related document, still inside the workspace. */
  join(name: TenantModel, localField: string, as: string): PipelineStage[] {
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
