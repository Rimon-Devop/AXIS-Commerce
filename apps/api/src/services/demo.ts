import { randomBytes } from 'node:crypto';
import mongoose, { type Model } from 'mongoose';
import { Membership, SessionModel, User, WorkspaceModel } from '../db/models';
import { TENANT_MODELS } from '../db/scope';
import { buildDemoCopy } from '../seed/data';
import { insertSeed } from '../seed/load';

const { trusted } = mongoose;
/** Memberships lead to the people of a copy, so they are deleted after everything else. */
const CONTENTS = Object.entries(TENANT_MODELS).filter(([name]) => name !== 'Membership');
const QUIET = 2 * 60_000;
const SPARE_DAYS = 30;
/** The start counts as well, because somebody has usually just woken the server. */
let lastOpened = Date.now();
const expired = () => ({ demoCopy: true, expiresAt: trusted({ $lte: new Date() }) });

/**
 * Gives a visitor a workspace of their own, so nothing they do reaches the
 * showcase or another visitor. Returns null when every copy is in use.
 */
export async function createDemoCopy(expiresAt: Date, limit: number) {
  lastOpened = Date.now();
  const spare = await WorkspaceModel.findOneAndUpdate(
    { demoCopy: true, spare: trusted({ $ne: null }), expiresAt: trusted({ $gt: new Date() }) },
    { spare: null, expiresAt },
  ).lean();
  if (spare) {
    const { userId } = await Membership.findOne({ workspaceId: spare._id }).orFail().lean();
    return User.findById(userId).orFail().lean();
  }
  await removeExpiredCopies();
  if ((await WorkspaceModel.countDocuments({ demoCopy: true })) >= limit) return null;
  const data = buildDemoCopy(randomBytes(9).toString('hex'), expiresAt);
  await insertSeed(data);
  return User.findById(data.users[0]?._id).orFail().lean();
}

/**
 * Keeps one finished copy waiting, because making one takes a small server many
 * seconds. Waits for a quiet moment. Copies of another version are thrown away.
 */
export async function keepSpare(version: string, limit: number, quiet = QUIET): Promise<boolean> {
  await WorkspaceModel.updateMany(
    { demoCopy: true, spare: trusted({ $nin: [null, version] }) },
    { spare: null, expiresAt: new Date() },
  );
  await removeExpiredCopies();
  if (Date.now() - lastOpened < quiet) return false;
  if (await WorkspaceModel.exists({ demoCopy: true, spare: version })) return false;
  if ((await WorkspaceModel.countDocuments({ demoCopy: true })) >= limit) return false;
  // Offered only once complete. One that is interrupted here ends by itself.
  const data = buildDemoCopy(randomBytes(9).toString('hex'), new Date(Date.now() + 10 * 60_000));
  await insertSeed(data);
  await WorkspaceModel.updateOne(
    { _id: data.workspaces[0]?._id },
    { spare: version, expiresAt: new Date(Date.now() + SPARE_DAYS * 86_400_000) },
  );
  return true;
}

/** Ends a copy now. Its data goes with the next cleanup. */
export async function endDemoCopy(userId: string): Promise<void> {
  const memberships = await Membership.find({ userId }).lean();
  await WorkspaceModel.updateMany(
    { _id: trusted({ $in: memberships.map((m) => m.workspaceId) }), demoCopy: true },
    { expiresAt: new Date() },
  );
}

/** Safe to run twice at once. The workspace goes last, so an interrupted run is finished later. */
export async function removeExpiredCopies(): Promise<number> {
  const workspaces = await WorkspaceModel.find(expired()).select('_id').limit(50).lean();
  for (const { _id: workspaceId } of workspaces) {
    const members = await Membership.find({ workspaceId }).lean();
    const users = trusted({ $in: members.map((member) => member.userId) });
    await Promise.all([
      ...CONTENTS.map(([, model]) =>
        (model as unknown as Model<unknown>).deleteMany({ workspaceId }),
      ),
      SessionModel.deleteMany({ userId: users }),
      User.deleteMany({ _id: users }),
    ]);
    await Membership.deleteMany({ workspaceId });
    await WorkspaceModel.deleteOne({ _id: workspaceId });
  }
  return workspaces.length;
}
