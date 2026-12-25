import {
  accountSchema,
  accountUpdate,
  auditLogSchema,
  auditQuery,
  invitationCreate,
  invitationCreated,
  invitationWithdraw,
  inviteAccept,
  inviteLookup,
  inviteSchema,
  memberUpdate,
  passwordChange,
  preferencesUpdate,
  sessionSchema,
  settingsSchema,
  storeUpdate,
  teamSchema,
  workspaceUpdate,
} from '@axis/contracts';
import type { Config } from '../config';
import { setSessionCookie } from '../http/middleware';
import type { Api } from '../http/router';
import { changePassword, endOtherSessions, getAccount, renameAccount } from '../services/account';
import { listAuditLog } from '../services/audit-log';
import type { AuthService } from '../services/auth';
import { getSettings, renameWorkspace, savePreferences, updateStore } from '../services/settings';
import { oid } from '../services/shared';
import {
  acceptInvitation,
  createInvitation,
  getTeam,
  lookUpInvitation,
  updateMember,
  withdrawInvitation,
} from '../services/team';

export function registerSettingsRoutes(api: Api, auth: AuthService, config: Config): void {
  api.workspace(
    'workspace:read',
    'get',
    '/settings',
    { summary: 'Workspace name and what each store charges', response: settingsSchema },
    ({ scope }) => getSettings(scope),
  );
  api.workspace(
    'settings:write',
    'patch',
    '/settings',
    { summary: 'Rename the workspace', body: workspaceUpdate, response: settingsSchema },
    async ({ scope, key, body }) => {
      await renameWorkspace(scope, key, body);
      return getSettings(scope);
    },
  );
  api.workspace(
    'settings:write',
    'patch',
    '/stores/:id',
    {
      summary: 'Change the name of a store, its rates for new orders, and whether its shop is open',
      body: storeUpdate,
      response: settingsSchema,
    },
    async ({ scope, key, id, body }) => {
      await updateStore(scope, key, id, body);
      return getSettings(scope);
    },
  );
  api.workspace(
    'preferences:write',
    'patch',
    '/preferences',
    { summary: 'Choose the store you want to see first', body: preferencesUpdate },
    async ({ scope, key, body }) => {
      await savePreferences(scope, key, body);
      return undefined;
    },
  );

  api.workspace(
    'team:read',
    'get',
    '/members',
    { summary: 'Members and open invitations', response: teamSchema },
    ({ scope }) => getTeam(scope),
  );
  api.workspace(
    'team:write',
    'patch',
    '/members/:id',
    {
      summary: 'Change the role of a member, or suspend their access',
      body: memberUpdate,
      response: teamSchema,
    },
    async ({ scope, key, id, body }) => {
      await updateMember(scope, key, id, body);
      return getTeam(scope);
    },
  );
  api.workspace(
    'team:write',
    'post',
    '/invitations',
    {
      summary: 'Create a link that lets one person join. Nothing is sent',
      body: invitationCreate,
      response: invitationCreated,
    },
    ({ scope, key, body }) => createInvitation(scope, config, key, body),
  );
  api.workspace(
    'team:write',
    'post',
    '/invitations/:id/withdraw',
    {
      summary: 'Make an invitation link useless',
      body: invitationWithdraw,
      response: teamSchema,
    },
    async ({ scope, key, id }) => {
      await withdrawInvitation(scope, key, id);
      return getTeam(scope);
    },
  );
  // The link is sent in the body, so it never appears in a log.
  api.public(
    'post',
    '/invites/lookup',
    { summary: 'What an invitation link leads to', body: inviteLookup, response: inviteSchema },
    ({ req, body }) => lookUpInvitation(config, req.session, body.token),
  );
  api.public(
    'post',
    '/invites/accept',
    {
      summary: 'Join a workspace, with a new account or the one you are signed in to',
      body: inviteAccept,
      response: sessionSchema,
    },
    async ({ req, res, body }) => {
      const joined = await acceptInvitation(config, req.session, body, req.id);
      if (!joined.created && req.session) return auth.describe(req.session);
      if (req.session) await auth.revoke(req.session);
      const session = await auth.startFor(joined.userId, joined.until);
      setSessionCookie(res, config, session);
      return auth.describe(session);
    },
  );

  api.workspace(
    'audit:read',
    'get',
    '/audit-log',
    { summary: 'Who changed what, newest first', query: auditQuery, response: auditLogSchema },
    ({ scope, query }) => listAuditLog(scope, query),
  );

  api.session(
    'get',
    '/account',
    { summary: 'Your name and where you are signed in', response: accountSchema },
    ({ session }) => getAccount(session),
  );
  api.session(
    'patch',
    '/account',
    { summary: 'Change your name', body: accountUpdate, response: accountSchema },
    async ({ session, body }) => {
      await renameAccount(session, body.name);
      return getAccount(session);
    },
  );
  api.session(
    'post',
    '/account/password',
    {
      summary: 'Change your password. Every session ends and you get a new one',
      body: passwordChange,
      response: sessionSchema,
    },
    async ({ res, session, body }) => {
      await changePassword(session, body);
      const renewed = await auth.startFor(oid(session.userId), null);
      setSessionCookie(res, config, renewed);
      return auth.describe(renewed);
    },
  );
  api.session(
    'post',
    '/account/sign-out-others',
    { summary: 'End all your other sessions', response: accountSchema },
    async ({ session }) => {
      await endOtherSessions(session);
      return getAccount(session);
    },
  );
}
