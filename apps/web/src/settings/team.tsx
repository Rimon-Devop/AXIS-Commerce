import { useQuery } from '@tanstack/react-query';
import { Check, Copy, UserPlus } from 'lucide-react';
import { useRef, useState } from 'react';
import type { InvitationCreated, InvitationRow, MemberRow, Team } from '@axis/contracts';
import { ROLE_LABELS, ROLE_PERMISSIONS, ROLES, type Permission } from '@axis/contracts/permissions';
import { get } from '../api';
import {
  Actions,
  fieldError,
  FormError,
  readForm,
  SelectField,
  TextField,
  useCommand,
} from '../ui/form';
import { Load } from '../ui/load';
import { Modal } from '../ui/modal';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { SkeletonRows } from '../ui/states';
import { announce } from '../ui/toast';
import { SettingsTabs } from './tabs';

const until = (instant: string) =>
  new Date(instant).toLocaleString('en-GB', {
    ...{ day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' },
  });

export default function TeamPage() {
  const { can } = useWorkspace();
  return can('team:read') ? <TeamList /> : <NoAccess title="Team" what="the team" />;
}

function TeamList() {
  const { workspace, api, can } = useWorkspace();
  const [open, setOpen] = useState<'invite' | MemberRow | InvitationRow | null>(null);
  const team = useQuery({
    queryKey: ['team', workspace.slug],
    queryFn: () => get<Team>(`${api}/members`),
  });
  const canWrite = can('team:write');
  const close = () => setOpen(null);
  const row = 'flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-3 sm:px-5';
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader title="Team">
        {canWrite && (
          <button
            type="button"
            className="control control-primary max-sm:w-full"
            onClick={() => setOpen('invite')}
          >
            <UserPlus size={16} aria-hidden />
            Invite someone
          </button>
        )}
      </PageHeader>
      <SettingsTabs />
      <Panel title="Members">
        <Load query={team} what="the team" skeleton={<SkeletonRows label="Loading the team" />}>
          {({ members }) => (
            <ul>
              {members.map((member) => (
                <li key={member.id} className={row}>
                  <div className="mr-auto min-w-0">
                    <p className="font-semibold break-words">
                      {member.name}
                      {member.you && <span className="font-normal text-muted"> (you)</span>}
                    </p>
                    {member.email && <p className="break-all text-muted">{member.email}</p>}
                  </div>
                  <p className="sm:w-44">
                    {ROLE_LABELS[member.role]}
                    {member.state === 'suspended' && (
                      <span className="block font-medium text-negative">Suspended</span>
                    )}
                  </p>
                  {canWrite && (
                    <div className="w-20 text-right">
                      {!member.you && (
                        <button
                          type="button"
                          className="control control-small"
                          aria-label={`Change access of ${member.name}`}
                          onClick={() => setOpen(member)}
                        >
                          Change
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Load>
      </Panel>
      {!!team.data?.invitations.length && (
        <Panel title="Open invitations">
          <ul>
            {team.data.invitations.map((invitation) => (
              <li key={invitation.id} className={row}>
                <div className="mr-auto min-w-0">
                  <p className="font-medium break-all">{invitation.email}</p>
                  <p className="text-muted">
                    Invited by {invitation.invitedBy}. Works until {until(invitation.expiresAt)}.
                  </p>
                </div>
                <p className="sm:w-44">{ROLE_LABELS[invitation.role]}</p>
                {canWrite && (
                  <button
                    type="button"
                    className="control control-small"
                    aria-label={`Withdraw the invitation for ${invitation.email}`}
                    onClick={() => setOpen(invitation)}
                  >
                    Withdraw
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <RoleTable />
      {open === 'invite' && <InviteDialog onClose={close} />}
      {open && open !== 'invite' && 'expiresAt' in open && (
        <WithdrawDialog invitation={open} onClose={close} />
      )}
      {open && open !== 'invite' && 'state' in open && (
        <MemberDialog
          member={team.data?.members.find((item) => item.id === open.id) ?? open}
          onClose={close}
        />
      )}
    </div>
  );
}

const AREAS: [string, Permission | null, ...Permission[]][] = [
  ['Overview', 'overview:read'],
  ['Orders', 'orders:read', 'orders:write'],
  ['Returns', 'returns:read', 'returns:request', 'returns:decide', 'returns:receive'],
  ['Products', 'products:read', 'products:write'],
  ['Inventory', 'inventory:read', 'inventory:write'],
  ['Customers', 'customers:read', 'customers:write'],
  ['Sales and reports', 'reports:read'],
  ['Pixels and events', 'pixels:read', 'pixels:write'],
  ['Integrations', 'integrations:read', 'integrations:write'],
  ['Activity and automations', 'activity:read', 'automations:write'],
  ['Team', 'team:read', 'team:write'],
  ['Audit log', 'audit:read'],
  ['Workspace and stores', 'workspace:read', 'settings:write'],
];

/** Read from the same table that the server enforces. */
function RoleTable() {
  return (
    <Panel title="What each role can do">
      <div
        className="overflow-x-auto border-t border-line"
        tabIndex={0}
        role="region"
        aria-label="Permissions by role"
      >
        <table className="grid-table min-w-[760px]">
          <thead>
            <tr>
              <th scope="col">Area</th>
              {ROLES.map((role) => (
                <th key={role} scope="col">
                  {ROLE_LABELS[role]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {AREAS.map(([area, read, ...write]) => (
              <tr key={area}>
                <th scope="row" className="font-medium">
                  {area}
                </th>
                {ROLES.map((role) => {
                  const has = ROLE_PERMISSIONS[role];
                  const changes = write.some((permission) => has.includes(permission));
                  const reads = !!read && has.includes(read);
                  return (
                    <td key={role} className={changes ? '' : 'text-muted'}>
                      {changes ? 'View and change' : reads ? 'View' : 'None'}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function RoleOptions() {
  return ROLES.map((role) => (
    <option key={role} value={role}>
      {ROLE_LABELS[role]}
    </option>
  ));
}

function MemberDialog({ member, onClose }: { member: MemberRow; onClose: () => void }) {
  const { api } = useWorkspace();
  const save = useCommand({
    method: 'PATCH',
    path: `${api}/members/${member.id}`,
    onSuccess: () => {
      announce('Access changed');
      onClose();
    },
  });
  return (
    <Modal title={`Access of ${member.name}`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          const { role, state } = readForm(event);
          save.mutate({ version: member.version, role, state });
        }}
      >
        <SelectField label="Role" name="role" defaultValue={member.role}>
          <RoleOptions />
        </SelectField>
        <SelectField
          label="Access"
          name="state"
          defaultValue={member.state}
          hint="Suspended members keep their account but cannot open this workspace."
        >
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </SelectField>
        <p className="text-muted">The change applies at once, also where they are signed in.</p>
        <FormError error={save.error} />
        <Actions submit="Save access" busy={save.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}

function InviteDialog({ onClose }: { onClose: () => void }) {
  const { workspace, api } = useWorkspace();
  const [created, setCreated] = useState<InvitationCreated | null>(null);
  const save = useCommand<InvitationCreated>({
    path: `${api}/invitations`,
    onSuccess: setCreated,
  });
  if (created) return <LinkDialog invitation={created} onClose={onClose} />;
  return (
    <Modal title="Invite someone" onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          const { email, role } = readForm(event);
          save.mutate({ email, role });
        }}
      >
        <TextField
          label="Email"
          name="email"
          type="email"
          maxLength={254}
          hint={
            workspace.demo
              ? 'The demo takes invented addresses only, such as sam@example.test.'
              : 'They sign in with this address.'
          }
          error={fieldError(save.error, 'email')}
        />
        <SelectField label="Role" name="role" defaultValue="viewer">
          <RoleOptions />
        </SelectField>
        <p className="text-muted">AXIS sends no email. You get a link to pass on yourself.</p>
        <FormError error={save.error} fields={['email']} />
        <Actions submit="Create link" busy={save.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}

function LinkDialog({
  invitation,
  onClose,
}: {
  invitation: InvitationCreated;
  onClose: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  // After the # it never reaches a server log.
  const link = `${location.origin}/accept-invite#${invitation.token}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Without permission, selecting it lets the person copy it by hand.
      field.current?.select();
    }
  };
  return (
    <Modal title="Invitation link" onClose={onClose}>
      <div className="space-y-4">
        <p>
          Give this link to <b className="font-semibold break-all">{invitation.email}</b>. It works
          once, until {until(invitation.expiresAt)}. It is not shown again.
        </p>
        <TextField
          label="Link"
          readOnly
          value={link}
          ref={field}
          onFocus={(event) => event.target.select()}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="control max-sm:flex-1" onClick={() => void copy()}>
            {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
            <span role="status">{copied ? 'Copied' : 'Copy link'}</span>
          </button>
          <button type="button" className="control control-primary max-sm:flex-1" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}

function WithdrawDialog({
  invitation,
  onClose,
}: {
  invitation: InvitationRow;
  onClose: () => void;
}) {
  const { api } = useWorkspace();
  const save = useCommand({
    path: `${api}/invitations/${invitation.id}/withdraw`,
    onSuccess: () => {
      announce('Invitation withdrawn');
      onClose();
    },
  });
  return (
    <Modal title="Withdraw this invitation?" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate({ withdraw: true });
        }}
      >
        <p>
          The link for <b className="font-semibold break-all">{invitation.email}</b> stops working.
          You can create a new one later.
        </p>
        <FormError error={save.error} />
        <Actions
          danger
          submit="Withdraw invitation"
          back="Keep it"
          busy={save.isPending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
