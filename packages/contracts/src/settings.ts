import { z } from 'zod';
import { count, currency, cursor, instant, minor, objectId, slug, text, version } from './common';
import { MIN_PASSWORD } from './choices';
import { ROLES } from './permissions';

const role = z.enum(ROLES);
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.').max(254));
const newPassword = z
  .string()
  .min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters.`)
  .max(200, 'Use 200 characters or fewer.');

// Workspace and stores
export const settingsSchema = z.object({
  slug,
  name: z.string(),
  version,
  stores: z.array(
    z.object({
      id: objectId,
      slug,
      name: z.string(),
      type: z.enum(['native', 'imported']),
      currency,
      timezone: z.string(),
      shippingMinor: minor,
      taxBasisPoints: count,
      shopOpen: z.boolean(),
      version,
    }),
  ),
});
export type Settings = z.infer<typeof settingsSchema>;
export type StoreSettings = Settings['stores'][number];

export const workspaceUpdate = z.strictObject({ version, name: text(60) });
/** An imported store can only be renamed. Its rates belong to the shop it comes from. */
export const storeUpdate = z.strictObject({
  version,
  name: text(60),
  rates: z
    .strictObject({
      shippingMinor: z
        .int('Enter an amount.')
        .min(0, 'Enter 0 or more.')
        .max(10_000_000, 'This amount is too high.'),
      taxBasisPoints: z
        .int('Use at most two decimals.')
        .min(0, 'Enter 0 or more.')
        .max(5000, 'Enter 50% or less.'),
      shopOpen: z.boolean(),
    })
    .optional(),
});

// Team
export const memberRow = z.object({
  id: objectId,
  name: z.string(),
  email: z.string().nullable(),
  role,
  state: z.enum(['active', 'suspended']),
  you: z.boolean(),
  version,
});
export type MemberRow = z.infer<typeof memberRow>;
const invitationRow = z.object({
  id: objectId,
  email: z.string(),
  role,
  invitedBy: z.string(),
  expiresAt: instant,
});
export type InvitationRow = z.infer<typeof invitationRow>;
export const teamSchema = z.object({
  members: z.array(memberRow),
  /** Only those that can still be used. */
  invitations: z.array(invitationRow),
});
export type Team = z.infer<typeof teamSchema>;
export const memberUpdate = z.strictObject({
  version,
  role,
  state: z.enum(['active', 'suspended']),
});
export const invitationCreate = z.strictObject({ email, role });
export const invitationWithdraw = z.strictObject({ withdraw: z.literal(true) });
/** The only answer that holds the link. Nothing is sent by email. */
export const invitationCreated = invitationRow.extend({ token: z.string() });
export type InvitationCreated = z.infer<typeof invitationCreated>;

const token = z.string().regex(/^[0-9a-f]{24}\.[\w-]{43}$/, 'This link is not complete.');
export const inviteLookup = z.strictObject({ token });
export const inviteSchema = z.object({
  workspace: z.string(),
  invitedBy: z.string(),
  email: z.string(),
  role,
  expiresAt: instant,
  /** `join` needs a sign-in with this email. `create` makes a new account. */
  next: z.enum(['create', 'signIn', 'join']),
  /** An account made in a private demo copy is deleted together with it. */
  temporary: z.boolean(),
});
export type Invite = z.infer<typeof inviteSchema>;
export const inviteAccept = z.strictObject({
  token,
  account: z.strictObject({ name: text(60), password: newPassword }).optional(),
});

// Audit log
export const AUDIT_GROUPS = ['orders', 'stock', 'settings', 'background'] as const;
export const auditQuery = z.strictObject({
  group: z.enum(AUDIT_GROUPS).optional(),
  cursor,
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const auditLogSchema = z.object({
  items: z.array(
    z.object({
      id: objectId,
      at: instant,
      who: z.string(),
      summary: z.string(),
      /** What was changed, such as an order number, when it has a name. */
      subject: z.string().nullable(),
      resource: z.string(),
      resourceId: objectId,
      correlationId: z.string().nullable(),
    }),
  ),
  nextCursor: z.string().nullable(),
});
export type AuditLog = z.infer<typeof auditLogSchema>;

// The person
export const preferencesUpdate = z.strictObject({ defaultStore: slug });
export const accountSchema = z.object({
  name: z.string(),
  email: z.string().nullable(),
  /** Demo visitors have none. */
  hasPassword: z.boolean(),
  sessions: z.array(
    z.object({ id: objectId, current: z.boolean(), startedAt: instant, expiresAt: instant }),
  ),
});
export type Account = z.infer<typeof accountSchema>;
export const accountUpdate = z.strictObject({ name: text(60) });
export const passwordChange = z.strictObject({
  current: z.string().min(1, 'Enter your current password.').max(200),
  next: newPassword,
});
