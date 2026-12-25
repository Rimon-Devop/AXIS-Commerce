import { createHmac, timingSafeEqual } from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import {
  ROLE_LABELS,
  type Invite,
  type InvitationCreated,
  type InvitationRow,
  type Role,
  type Team,
} from '@axis/contracts';
import type { Config } from '../config';
import { audit, duplicateOf, runOnce, stale, transact } from '../db/command';
import {
  AuditLog,
  Invitation,
  Membership,
  SessionModel,
  User,
  WorkspaceModel,
  type InvitationDoc,
  type WorkspaceDoc,
} from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';
import { accountEmail, hashPassword, shownEmail, type ActiveSession } from './auth';
import { isInvented, oid } from './shared';

const { trusted } = mongoose;
type Secret = Pick<Config, 'SESSION_SECRET'>;
const VALID_DAYS = 7;
const MAX_OPEN = 20;
const usable = () => ({ state: 'open' as const, expiresAt: trusted({ $gt: new Date() }) });

const seal = (id: string, { SESSION_SECRET }: Secret) =>
  createHmac('sha256', SESSION_SECRET).update(`invitation:${id}`).digest('base64url');

const describe = (invitation: InvitationDoc): InvitationRow => ({
  id: String(invitation._id),
  email: invitation.email,
  role: invitation.role,
  invitedBy: invitation.invitedBy,
  expiresAt: invitation.expiresAt.toISOString(),
});

export async function getTeam(scope: WorkspaceScope): Promise<Team> {
  const members = await scope.find('Membership', {});
  const [users, invitations] = await Promise.all([
    User.find({ _id: trusted({ $in: members.map((member) => member.userId) }) }).lean(),
    scope.find('Invitation', usable(), { sort: { _id: -1 } }),
  ]);
  return {
    members: members
      .map((member) => {
        const user = users.find((item) => item._id.equals(member.userId));
        const you = String(member.userId) === scope.actor.id;
        return {
          id: String(member._id),
          name: user?.displayName ?? 'Unknown',
          // A visitor's address is made up by AXIS and says nothing.
          email: user?.passwordHash ? shownEmail(user.emailNormalized) : null,
          role: member.role,
          state: member.state,
          you,
          version: member.version,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
    invitations: invitations.map(describe),
  };
}

/** Every change to the team meets here, so changes at the same moment happen one after another. */
async function lockTeam(scope: WorkspaceScope, tx: ClientSession): Promise<void> {
  await WorkspaceModel.updateOne(
    { _id: scope.workspaceId },
    { $inc: { teamVersion: 1 } },
    { session: tx },
  );
  // Whoever is no longer an owner by now must not decide anything.
  const own = { userId: scope.actor.id, role: 'owner', state: 'active' };
  if (!(await scope.findOne('Membership', own, tx))) {
    throw new HttpError(403, 'FORBIDDEN', 'Your role does not allow this any more.');
  }
}

export async function updateMember(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number; role: Role; state: 'active' | 'suspended' },
): Promise<void> {
  const target = { _id: oid(id) };
  if (!(await scope.findOne('Membership', target))) throw notFound('Member not found.');
  await runOnce(scope, key, `member.update:${id}`, input, async (tx) => {
    await lockTeam(scope, tx);
    const member = await scope.findOne('Membership', target, tx);
    if (!member) throw notFound('Member not found.');
    // Nobody can lock themselves out, so an active owner always remains.
    if (String(member.userId) === scope.actor.id) {
      throw new HttpError(409, 'OWN_ACCESS', 'Another owner has to change your access.');
    }
    const { role, state, version } = input;
    const changed = await scope.update(
      'Membership',
      { ...target, version },
      { $set: { role, state }, $inc: { version: 1 } },
      tx,
    );
    if (!changed) throw stale();
    // Links made by an owner who loses access would let that person back in.
    const lost = member.role === 'owner' && (role !== 'owner' || state !== 'active');
    const theirs = lost
      ? await scope.find('Invitation', { ...usable(), invitedById: member.userId }, { tx })
      : [];
    for (const { _id } of theirs) {
      await scope.update('Invitation', { _id }, { $set: { state: 'withdrawn' } }, tx);
    }
    const user = await User.findById(member.userId).session(tx).lean();
    const parts = [
      member.role !== role && `role changed to ${ROLE_LABELS[role]}`,
      member.state !== state && (state === 'suspended' ? 'access suspended' : 'access restored'),
      theirs.length > 0 && `open invitations withdrawn: ${theirs.length}`,
    ].filter(Boolean);
    await audit(scope, tx, {
      action: 'member.updated',
      resourceType: 'member',
      resourceId: member._id,
      summary: `${user?.displayName ?? 'Member'}: ${parts.join(', ') || 'saved without a change'}`,
    });
    return id;
  });
}

export async function createInvitation(
  scope: WorkspaceScope,
  config: Secret,
  key: string,
  input: { email: string; role: Role },
): Promise<InvitationCreated> {
  const { email, role } = input;
  const refuse = (status: number, code: string, message: string) =>
    new HttpError(status, code, message, [{ path: 'email', message }]);
  if (scope.workspace.demo && !isInvented(email)) {
    throw refuse(
      400,
      'INVALID_REQUEST',
      'The demo takes only invented addresses, like sam@example.test.',
    );
  }
  const id = await runOnce(scope, key, 'invitation.create', input, async (tx) => {
    await lockTeam(scope, tx);
    const user = await User.findOne({ emailNormalized: accountEmail(scope.workspace, email) })
      .session(tx)
      .lean();
    if (user && (await scope.findOne('Membership', { userId: user._id }, tx))) {
      throw refuse(409, 'ALREADY_EXISTS', 'This person is already in the team.');
    }
    const open = await scope.find('Invitation', usable(), { tx });
    if (open.some((item) => item.email === email)) {
      throw refuse(
        409,
        'ALREADY_EXISTS',
        'There is an open invitation. Withdraw it to make a new link.',
      );
    }
    if (open.length >= MAX_OPEN) {
      throw new HttpError(409, 'TOO_MANY', `At most ${MAX_OPEN} invitations can be open.`);
    }
    const expiresAt = new Date(Date.now() + VALID_DAYS * 86_400_000);
    const copyEnds = scope.workspace.expiresAt;
    const [invitationId] = await scope.insert(
      'Invitation',
      [
        {
          email,
          role,
          invitedBy: scope.actor.name,
          invitedById: scope.actor.id && oid(scope.actor.id),
          expiresAt: copyEnds && copyEnds < expiresAt ? copyEnds : expiresAt,
        },
      ],
      tx,
    );
    await audit(scope, tx, {
      action: 'invitation.created',
      resourceType: 'invitation',
      resourceId: invitationId,
      summary: `Invitation created for the role ${ROLE_LABELS[role]}`,
    });
    return String(invitationId);
  });
  const invitation = await scope.findOne('Invitation', { _id: oid(id) });
  if (!invitation) throw notFound('Invitation not found.');
  return { ...describe(invitation), token: `${id}.${seal(id, config)}` };
}

export async function withdrawInvitation(
  scope: WorkspaceScope,
  key: string,
  id: string,
): Promise<void> {
  const target = { _id: oid(id) };
  if (!(await scope.findOne('Invitation', target))) throw notFound('Invitation not found.');
  await runOnce(scope, key, `invitation.withdraw:${id}`, {}, async (tx) => {
    await lockTeam(scope, tx);
    const done = await scope.update(
      'Invitation',
      { ...target, state: 'open' },
      { $set: { state: 'withdrawn' } },
      tx,
    );
    if (!done) {
      throw new HttpError(
        409,
        'CHANGED_ELSEWHERE',
        'This invitation was already used or withdrawn.',
      );
    }
    await audit(scope, tx, {
      action: 'invitation.withdrawn',
      resourceType: 'invitation',
      resourceId: done._id,
      summary: `Invitation for the role ${ROLE_LABELS[done.role]} withdrawn`,
    });
    return id;
  });
}

/** One answer for wrong, used, withdrawn and expired links, so a link cannot be explored. */
async function openInvitation(config: Secret, token: string) {
  const [id = '', given = ''] = token.split('.');
  const expected = Buffer.from(seal(id, config));
  const actual = Buffer.from(given);
  const genuine = expected.length === actual.length && timingSafeEqual(expected, actual);
  const invitation = genuine
    ? await Invitation.findOne({ _id: id, ...usable() }).lean<InvitationDoc>()
    : null;
  const workspace =
    invitation && (await WorkspaceModel.findById(invitation.workspaceId).lean<WorkspaceDoc>());
  if (!invitation || !workspace || (workspace.expiresAt && workspace.expiresAt <= new Date())) {
    throw notFound('This invitation is not valid any more. Ask for a new link.');
  }
  const emailNormalized = accountEmail(workspace, invitation.email);
  const user = await User.findOne({ emailNormalized }).lean();
  return { invitation, workspace, user, emailNormalized };
}

export async function lookUpInvitation(
  config: Secret,
  session: ActiveSession | null,
  token: string,
): Promise<Invite> {
  const { invitation, workspace, user } = await openInvitation(config, token);
  const { email, role, invitedBy, expiresAt } = describe(invitation);
  const next = !user ? 'create' : session?.userId === String(user._id) ? 'join' : 'signIn';
  return {
    workspace: workspace.name,
    email,
    role,
    invitedBy,
    expiresAt,
    next,
    temporary: workspace.demoCopy,
  };
}

/** Uses the link once. Returns who joined, and until when a new session may last. */
export async function acceptInvitation(
  config: Secret,
  session: ActiveSession | null,
  input: { token: string; account?: { name: string; password: string } | undefined },
  requestId: string,
): Promise<{ userId: mongoose.Types.ObjectId; created: boolean; until: Date | null }> {
  const { invitation, workspace, user, emailNormalized } = await openInvitation(
    config,
    input.token,
  );
  if (user && session?.userId !== String(user._id)) {
    throw new HttpError(409, 'SIGN_IN_FIRST', `Sign in as ${invitation.email} to join.`);
  }
  if (!user && !input.account) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Choose a name and a password.');
  }
  // Slow on purpose, so it stays outside the transaction.
  const passwordHash = input.account && !user ? await hashPassword(input.account.password) : null;
  try {
    return await transact(async (tx) => {
      const used = await Invitation.findOneAndUpdate(
        { _id: invitation._id, ...usable() },
        { $set: { state: 'used' } },
        { session: tx },
      ).lean();
      if (!used) throw notFound('This invitation is not valid any more. Ask for a new link.');
      const { workspaceId, role } = invitation;
      let userId = user?._id;
      const name = user?.displayName ?? input.account?.name ?? '';
      if (!userId) {
        const person = new User({ emailNormalized, displayName: name, passwordHash });
        await person.save({ session: tx });
        userId = person._id;
      }
      const member = new Membership({ workspaceId, userId, role });
      await member.save({ session: tx });
      await new AuditLog({
        ...{ workspaceId, actorId: userId, actorName: name, requestId },
        ...{ action: 'member.joined', resourceType: 'member', resourceId: member._id },
        summary: `${name} joined as ${ROLE_LABELS[role]}`,
        at: workspace.referenceAt ?? new Date(),
      }).save({ session: tx });
      return { userId, created: !user, until: workspace.expiresAt ?? null };
    });
  } catch (error) {
    // The account or the membership appeared at the same moment.
    if (Object.keys(duplicateOf(error)).length) {
      throw new HttpError(409, 'CHANGED_ELSEWHERE', 'This was already done. Open the link again.');
    }
    throw error;
  }
}

/** Ends every session of a person, except one if given. */
export const endSessions = (userId: string, except: string | null) =>
  SessionModel.updateMany(
    {
      userId,
      revokedAt: null,
      ...(except ? { _id: trusted({ $ne: except }) } : {}),
    },
    { revokedAt: new Date() },
  );
