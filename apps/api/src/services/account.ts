import { verify } from '@node-rs/argon2';
import mongoose from 'mongoose';
import type { Account } from '@axis/contracts';
import { SessionModel, User } from '../db/models';
import { forbidden, HttpError } from '../http/errors';
import { hashPassword, type ActiveSession } from './auth';
import { endSessions } from './team';

/** The shared demo account belongs to everybody, so nobody may change it. */
function requireOwn(session: ActiveSession): void {
  if (session.demo === 'shared') throw forbidden();
}

export async function getAccount(session: ActiveSession): Promise<Account> {
  const { trusted } = mongoose;
  const user = await User.findById(session.userId).orFail().lean();
  const active = { revokedAt: null, expiresAt: trusted({ $gt: new Date() }) };
  const sessions =
    // Others who share the demo account are none of the visitor's business.
    session.demo === 'shared'
      ? await SessionModel.find({ _id: session.id }).lean()
      : await SessionModel.find({ userId: session.userId, ...active })
          .sort({ _id: -1 })
          .limit(50)
          .lean();
  return {
    name: user.displayName,
    email: session.email,
    hasPassword: !!user.passwordHash,
    sessions: sessions.map((item) => ({
      id: String(item._id),
      current: String(item._id) === session.id,
      startedAt: item._id.getTimestamp().toISOString(),
      expiresAt: item.expiresAt.toISOString(),
    })),
  };
}

/** Earlier entries in the history keep the name used at the time. */
export async function renameAccount(session: ActiveSession, name: string): Promise<void> {
  requireOwn(session);
  await User.updateOne({ _id: session.userId }, { $set: { displayName: name } });
}

export async function changePassword(
  session: ActiveSession,
  { current, next }: { current: string; next: string },
): Promise<void> {
  requireOwn(session);
  const user = await User.findById(session.userId).orFail().lean();
  if (!user.passwordHash) {
    throw new HttpError(409, 'NO_PASSWORD', 'Demo visitors have no password.');
  }
  if (!(await verify(user.passwordHash, current))) {
    const message = 'This is not your current password.';
    throw new HttpError(400, 'WRONG_PASSWORD', message, [{ path: 'current', message }]);
  }
  await User.updateOne(
    // Only if nobody changed it in the meantime.
    { _id: user._id, passwordHash: user.passwordHash },
    { $set: { passwordHash: await hashPassword(next) } },
  );
  // Whoever knew the old password, or stole a session, is signed out.
  await endSessions(session.userId, null);
}

export async function endOtherSessions(session: ActiveSession): Promise<void> {
  requireOwn(session);
  await endSessions(session.userId, session.id);
}
