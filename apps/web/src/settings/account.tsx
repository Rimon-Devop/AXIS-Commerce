import { useQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import type { Account, Session } from '@axis/contracts';
import { MIN_PASSWORD } from '@axis/contracts/choices';
import { get, loadSession, queryClient, SESSION_KEY } from '../api';
import { plural } from '../format';
import { fieldError, FormError, readForm, SelectField, TextField, useCommand } from '../ui/form';
import { Load } from '../ui/load';
import { PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { SkeletonRows } from '../ui/states';
import { announce } from '../ui/toast';
import { refreshShell } from './general';
import { SettingsTabs } from './tabs';

const when = (instant: string) =>
  new Date(instant).toLocaleString('en-GB', {
    ...{ day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' },
  });
const body = 'space-y-4 border-t border-line px-4 py-4 sm:px-5 [&>div]:max-w-md';

export default function AccountPage() {
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: loadSession, staleTime: Infinity });
  const account = useQuery({ queryKey: ['account'], queryFn: () => get<Account>('/account') });
  const shared = session.data?.demo === 'shared';
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader title="Your account" />
      <SettingsTabs />
      {shared && (
        <p role="status" className="rounded-control bg-info-tint px-4 py-2.5 text-info">
          Everybody uses this demo account, so it cannot be changed.
        </p>
      )}
      <Load
        query={account}
        what="your account"
        skeleton={<SkeletonRows label="Loading your account" />}
      >
        {(data) => (
          <div className="grid items-start gap-4 sm:gap-5 md:grid-cols-2">
            {!shared && <NamePanel account={data} />}
            <StorePanel />
            {data.hasPassword && <PasswordPanel />}
            {!shared && <SessionsPanel account={data} />}
          </div>
        )}
      </Load>
    </div>
  );
}

function Save({ label, busy }: { label: string; busy: boolean }) {
  return (
    <button type="submit" className="control" disabled={busy}>
      {busy ? 'Saving…' : label}
    </button>
  );
}

function NamePanel({ account }: { account: Account }) {
  const save = useCommand({
    method: 'PATCH',
    path: '/account',
    onSuccess: () => {
      refreshShell();
      announce('Name saved');
    },
  });
  return (
    <Panel title="Name">
      <form
        noValidate
        className={body}
        onSubmit={(event) => save.mutate({ name: readForm(event).name })}
      >
        <TextField
          label="Your name"
          name="name"
          autoComplete="name"
          maxLength={60}
          defaultValue={account.name}
          hint="Shown beside your changes from now on. Older entries keep the earlier name."
          error={fieldError(save.error, 'name')}
        />
        {account.email && <p className="break-all text-muted">Signed in as {account.email}</p>}
        <FormError error={save.error} fields={['name']} />
        <Save label="Save name" busy={save.isPending} />
      </form>
    </Panel>
  );
}

function StorePanel() {
  const { workspace, api, can } = useWorkspace();
  const save = useCommand({
    method: 'PATCH',
    path: `${api}/preferences`,
    onSuccess: () => {
      refreshShell();
      announce('First store saved');
    },
  });
  if (!can('preferences:write') || workspace.stores.length < 2) return null;
  return (
    <Panel title="First store">
      <form
        className={body}
        onSubmit={(event) => save.mutate({ defaultStore: readForm(event).store })}
      >
        <SelectField
          label="Open pages with"
          name="store"
          defaultValue={workspace.defaultStore ?? workspace.stores[0]?.slug}
          hint={`Only for you, in ${workspace.name}. Every page still has a store picker.`}
        >
          {workspace.stores.map((store) => (
            <option key={store.slug} value={store.slug}>
              {store.name}
            </option>
          ))}
        </SelectField>
        <FormError error={save.error} />
        <Save label="Save first store" busy={save.isPending} />
      </form>
    </Panel>
  );
}

function PasswordPanel() {
  const form = useRef<HTMLFormElement>(null);
  const save = useCommand<Session>({
    path: '/account/password',
    onSuccess: (session) => {
      queryClient.setQueryData(SESSION_KEY, session);
      form.current?.reset();
      announce('Password changed');
    },
  });
  return (
    <Panel title="Password">
      <form
        ref={form}
        noValidate
        className={body}
        onSubmit={(event) => {
          event.preventDefault();
          // Spaces can be part of a password, so nothing is trimmed.
          const values = new FormData(event.currentTarget);
          save.mutate({ current: String(values.get('current')), next: String(values.get('next')) });
        }}
      >
        <TextField
          label="Current password"
          name="current"
          type="password"
          autoComplete="current-password"
          error={fieldError(save.error, 'current')}
        />
        <TextField
          label="New password"
          name="next"
          type="password"
          autoComplete="new-password"
          hint={`At least ${MIN_PASSWORD} characters. Changing it signs you out everywhere else.`}
          error={fieldError(save.error, 'next')}
        />
        <FormError error={save.error} fields={['current', 'next']} />
        <Save label="Change password" busy={save.isPending} />
      </form>
    </Panel>
  );
}

function SessionsPanel({ account }: { account: Account }) {
  const others = account.sessions.filter((session) => !session.current).length;
  const end = useCommand<Account>({
    path: '/account/sign-out-others',
    onSuccess: () => announce('Signed out everywhere else'),
  });
  return (
    <Panel title="Where you are signed in">
      <ul className="border-t border-line">
        {account.sessions.map((session) => (
          <li key={session.id} className="border-b border-line px-4 py-3 last:border-0 sm:px-5">
            <p className="font-medium">{session.current ? 'This browser' : 'Another browser'}</p>
            <p className="text-muted">
              Since {when(session.startedAt)}. Ends {when(session.expiresAt)}.
            </p>
          </li>
        ))}
      </ul>
      {others > 0 && (
        <div className="space-y-3 border-t border-line px-4 py-3 sm:px-5">
          <button
            type="button"
            className="control"
            disabled={end.isPending}
            onClick={() => end.mutate({})}
          >
            Sign out of {plural(others, 'other browser')}
          </button>
          <FormError error={end.error} />
        </div>
      )}
    </Panel>
  );
}
