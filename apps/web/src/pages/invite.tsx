import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import type { Invite, Session } from '@axis/contracts';
import { MIN_PASSWORD } from '@axis/contracts/choices';
import { ROLE_LABELS } from '@axis/contracts/permissions';
import { ApiError, loadSession, post, queryClient, SESSION_KEY } from '../api';
import { fieldError, FormError, TextField } from '../ui/form';
import { Wordmark } from '../ui/logo';
import { Failed, SkeletonRows } from '../ui/states';

const NOT_VALID = 'This link does not work any more';

export default function InvitePage() {
  const token = useLocation().hash.slice(1);
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: loadSession, staleTime: Infinity });
  const invite = useQuery({
    queryKey: ['invite', token, session.data?.user.email ?? null],
    queryFn: () => post<Invite>('/invites/lookup', { token }),
    // Known first, because a signed-in request has to carry its own token.
    enabled: !!token && !session.isPending,
    gcTime: 0,
  });
  const gone =
    !token || (invite.error instanceof ApiError && [400, 404].includes(invite.error.status));
  return (
    <div className="min-h-dvh">
      <title>Invitation · AXIS</title>
      <header className="bg-nav px-6 py-5">
        <Link to="/" aria-label="AXIS, start page" className="on-dark inline-block">
          <Wordmark />
        </Link>
      </header>
      <main className="mx-auto w-full max-w-md px-6 py-10">
        {gone ? (
          <>
            <h1 className="text-2xl">{NOT_VALID}</h1>
            <p className="mt-2 text-muted">
              An invitation can be used once and expires after some days. Ask the person who invited
              you for a new link.
            </p>
            <Link to="/login" className="control mt-5">
              Go to sign in
            </Link>
          </>
        ) : invite.data ? (
          <Accept token={token} invite={invite.data} signedIn={session.data ?? null} />
        ) : invite.isError ? (
          <Failed error={invite.error} retry={() => void invite.refetch()} what="this invitation" />
        ) : (
          <SkeletonRows label="Loading the invitation" rows={3} />
        )}
      </main>
    </div>
  );
}

function Accept({
  token,
  invite,
  signedIn,
}: {
  token: string;
  invite: Invite;
  signedIn: Session | null;
}) {
  const navigate = useNavigate();
  const accept = useMutation({
    mutationFn: (account?: { name: string; password: string }) =>
      post<Session>('/invites/accept', { token, ...(account ? { account } : {}) }),
    onSuccess: (session) => {
      const joined = session.workspaces.find((item) => item.name === invite.workspace);
      queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== SESSION_KEY[0] });
      queryClient.setQueryData(SESSION_KEY, session);
      void navigate(`/app/${(joined ?? session.workspaces[0])?.slug ?? ''}`, { replace: true });
    },
  });
  return (
    <>
      <h1 className="text-2xl break-words">Join {invite.workspace}</h1>
      <p className="mt-2 text-muted">
        {invite.invitedBy} invited <b className="font-semibold break-all">{invite.email}</b> as{' '}
        {ROLE_LABELS[invite.role].toLowerCase()}.
      </p>
      <div className="mt-6">
        {invite.next === 'join' && (
          <>
            <button
              type="button"
              className="control control-primary min-h-11 w-full"
              disabled={accept.isPending}
              onClick={() => accept.mutate(undefined)}
            >
              {accept.isPending ? 'Joining…' : 'Join workspace'}
            </button>
            <div className="mt-3">
              <FormError error={accept.error} />
            </div>
          </>
        )}
        {invite.next === 'signIn' && <SignIn email={invite.email} signedIn={signedIn} />}
        {invite.next === 'create' && (
          <NewAccount
            busy={accept.isPending}
            error={accept.error}
            onSubmit={accept.mutate}
            note={
              <>
                {signedIn && `You will be signed out as ${signedIn.user.displayName}. `}
                {invite.temporary &&
                  'This is a private demo. The account is deleted together with it, and you cannot sign in to it again.'}
              </>
            }
          />
        )}
      </div>
    </>
  );
}

function NewAccount(props: {
  busy: boolean;
  error: Error | null;
  onSubmit: (account: { name: string; password: string }) => void;
  note: ReactNode;
}) {
  const { busy, error, onSubmit, note } = props;
  const [password, setPassword] = useState('');
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        onSubmit({ name: String(new FormData(event.currentTarget).get('name')), password });
      }}
    >
      <TextField
        label="Your name"
        name="name"
        autoComplete="name"
        maxLength={60}
        error={fieldError(error, 'account.name')}
      />
      <TextField
        label="Choose a password"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        hint={`At least ${MIN_PASSWORD} characters.`}
        error={fieldError(error, 'account.password')}
      />
      <p className="text-muted empty:hidden">{note}</p>
      <FormError error={error} fields={['account.name', 'account.password']} />
      <button type="submit" className="control control-primary min-h-11 w-full" disabled={busy}>
        {busy ? 'Creating…' : 'Create account and join'}
      </button>
    </form>
  );
}

function SignIn({ email, signedIn }: { email: string; signedIn: Session | null }) {
  const signIn = useMutation({
    mutationFn: (password: string) => post<Session>('/auth/login', { email, password }),
    // The invitation is looked up again for the new person.
    onSuccess: (session) => queryClient.setQueryData(SESSION_KEY, session),
  });
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        signIn.mutate(String(new FormData(event.currentTarget).get('password')));
      }}
    >
      <p>
        This address already has an account
        {signedIn ? `, and you are signed in as ${signedIn.user.displayName}` : ''}. Sign in with it
        to join.
      </p>
      <input type="hidden" name="email" autoComplete="username" value={email} readOnly />
      <TextField
        label={`Password for ${email}`}
        name="password"
        type="password"
        autoComplete="current-password"
        required
      />
      <FormError error={signIn.error} />
      <button
        type="submit"
        className="control control-primary min-h-11 w-full"
        disabled={signIn.isPending}
      >
        {signIn.isPending ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
