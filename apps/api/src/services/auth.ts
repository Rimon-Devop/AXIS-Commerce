import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import mongoose from 'mongoose';
import { ROLE_PERMISSIONS, type Role, type Session } from '@axis/contracts';
import type { Config } from '../config';
import { Membership, SessionModel, User, WorkspaceModel, type WorkspaceDoc } from '../db/models';
import { WorkspaceScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';

const SESSION_HOURS = 12;
export const DEMO_EMAIL = 'demo-viewer@example.test';

/** Argon2id with OWASP's recommended minimum cost. */
export const hashPassword = (password: string) =>
  hash(password, { memoryCost: 19_456, timeCost: 2, parallelism: 1 });

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
let decoyHash: Promise<string> | undefined;

export interface ActiveSession {
  token: string;
  userId: string;
  displayName: string;
  email: string | null;
  demo: boolean;
  expiresAt: Date;
}

export class AuthService {
  constructor(private readonly config: Config) {}

  async login(email: string, password: string): Promise<ActiveSession> {
    const user = await User.findOne({ emailNormalized: email.trim().toLowerCase() }).lean();
    // Always do the same work, so timing does not reveal which emails exist.
    decoyHash ??= hashPassword(randomBytes(16).toString('hex'));
    const matches = await verify(user?.passwordHash ?? (await decoyHash), password);
    if (!user?.passwordHash || !matches || user.accountStatus !== 'active') {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    return this.start(user, false, SESSION_HOURS * 60);
  }

  async startDemo(): Promise<ActiveSession> {
    const user = this.config.DEMO_MODE
      ? await User.findOne({ emailNormalized: DEMO_EMAIL, accountStatus: 'active' }).lean()
      : null;
    if (!user) throw notFound('The demo is not available here.');
    return this.start(user, true, this.config.DEMO_SESSION_TTL_MINUTES);
  }

  private async start(
    user: { _id: mongoose.Types.ObjectId; displayName: string; emailNormalized: string },
    demo: boolean,
    minutes: number,
  ): Promise<ActiveSession> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + minutes * 60_000);
    await SessionModel.create({ tokenHash: sha256(token), userId: user._id, demo, expiresAt });
    return {
      token,
      userId: String(user._id),
      displayName: user.displayName,
      email: demo ? null : user.emailNormalized,
      demo,
      expiresAt,
    };
  }

  async resolve(token: string | undefined): Promise<ActiveSession | null> {
    if (!token || token.length > 100) return null;
    // The TTL index removes rows late, so expiry is checked here as well.
    const session = await SessionModel.findOne({
      tokenHash: sha256(token),
      revokedAt: null,
      expiresAt: mongoose.trusted({ $gt: new Date() }),
    }).lean();
    if (!session || (session.demo && !this.config.DEMO_MODE)) return null;
    const user = await User.findOne({ _id: session.userId, accountStatus: 'active' }).lean();
    if (!user) return null;
    return {
      token,
      userId: String(user._id),
      displayName: user.displayName,
      email: session.demo ? null : user.emailNormalized,
      demo: session.demo,
      expiresAt: session.expiresAt,
    };
  }

  async revoke(token: string): Promise<void> {
    await SessionModel.updateOne({ tokenHash: sha256(token) }, { revokedAt: new Date() });
  }

  csrfToken(token: string): string {
    return createHmac('sha256', this.config.SESSION_SECRET).update(token).digest('base64url');
  }

  csrfMatches(token: string, candidate: string | undefined): boolean {
    const expected = Buffer.from(this.csrfToken(token));
    const actual = Buffer.from(candidate ?? '');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  async describe(session: ActiveSession): Promise<Session> {
    const memberships = await Membership.find({ userId: session.userId, state: 'active' }).lean();
    const workspaces = await Promise.all(
      memberships.map(async (membership) => {
        const workspace = await WorkspaceModel.findById(membership.workspaceId).lean();
        return workspace && { slug: workspace.slug, name: workspace.name, role: membership.role };
      }),
    );
    return {
      user: { displayName: session.displayName, email: session.email },
      demo: session.demo,
      expiresAt: session.expiresAt.toISOString(),
      csrfToken: this.csrfToken(session.token),
      workspaces: workspaces
        .filter((workspace) => workspace !== null)
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  /** Unknown workspaces and workspaces without a membership look the same. */
  async scope(
    session: ActiveSession,
    workspaceSlug: string,
    requestId: string,
  ): Promise<WorkspaceScope> {
    const workspace = await WorkspaceModel.findOne({ slug: workspaceSlug }).lean<WorkspaceDoc>();
    const membership =
      workspace &&
      (await Membership.findOne({
        workspaceId: workspace._id,
        userId: session.userId,
        state: 'active',
      }).lean());
    if (!workspace || !membership) throw notFound('Workspace not found.');
    const role = membership.role as Role;
    return new WorkspaceScope(workspace, role, new Set(ROLE_PERMISSIONS[role]), {
      id: session.userId,
      name: session.displayName,
      requestId,
    });
  }
}
