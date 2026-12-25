import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import type { Session } from '@axis/contracts';
import { loadSession, post, queryClient, SESSION_KEY } from '../api';
import { Wordmark } from '../ui/logo';

/** Only paths inside this app, so a crafted link cannot send people elsewhere. */
function safeNext(value: string | null): string | null {
  return value && /^\/app(\/|$)/.test(value) ? value : null;
}

/** One date line with sales above and issues below, as on the overview. */
function Motif() {
  const heights = [34, 52, 41, 66, 58, 83, 74, 96, 71, 104, 92, 126, 110, 138, 121, 152];
  return (
    <svg
      viewBox="0 0 640 260"
      className="w-full"
      preserveAspectRatio="xMinYMax meet"
      fill="none"
      aria-hidden
    >
      {heights.map((height, i) => (
        <path
          key={i}
          d={`M${20 + i * 40} 190V${190 - height}`}
          stroke="var(--color-nav-line)"
          strokeWidth="1.5"
        />
      ))}
      <path
        d={heights.map((height, i) => `${i ? 'L' : 'M'}${20 + i * 40} ${190 - height}`).join('')}
        stroke="var(--color-nav-tick)"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path d="M0 190H640" stroke="#fff" strokeWidth="1.5" />
      {[4, 10, 13].map((i) => (
        <g key={i}>
          <path d={`M${20 + i * 40} 190v26`} stroke="#d9a441" strokeWidth="1.5" />
          <path d={`m${20 + i * 40} 214 6 6-6 6-6-6Z`} fill="#d9a441" />
        </g>
      ))}
    </svg>
  );
}

export default function Login() {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const passwordField = useRef<HTMLInputElement>(null);
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: loadSession, staleTime: Infinity });
  const start = (result: Session) => queryClient.setQueryData(SESSION_KEY, result);
  const demo = useMutation({ mutationFn: () => post<Session>('/demo/sessions'), onSuccess: start });
  const signIn = useMutation({
    mutationFn: (body: { email: string; password: string }) => post<Session>('/auth/login', body),
    onSuccess: start,
    onError: () => {
      if (passwordField.current) {
        passwordField.current.value = '';
        passwordField.current.focus();
      }
    },
  });

  if (session.data) {
    const first = session.data.workspaces[0];
    return <Navigate to={next ?? (first ? `/app/${first.slug}` : '/app')} replace />;
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    signIn.mutate({ email: String(form.get('email')), password: String(form.get('password')) });
  };
  const busy = signIn.isPending || demo.isPending;
  const field = 'mt-1.5 h-11 w-full rounded-control border border-field bg-panel px-3 text-base';

  return (
    <div className="grid min-h-dvh md:grid-cols-[1.15fr_1fr]">
      <title>Sign in · AXIS</title>
      <div className="flex flex-col overflow-hidden bg-nav px-6 pt-6 text-nav-text sm:px-12 sm:pt-10">
        <Wordmark />
        <p className="mt-8 max-w-[15ch] font-display text-[30px] leading-[1.12] font-bold tracking-[-0.025em] text-balance text-white sm:mt-auto sm:text-[clamp(34px,4.2vw,58px)]">
          Every order, product and sales channel in one place.
        </p>
        <div className="mt-6 -mr-6 max-h-40 overflow-hidden sm:mt-12 sm:-mr-12 sm:max-h-none">
          <Motif />
        </div>
      </div>
      <main className="flex items-center justify-center px-6 py-10 sm:px-12">
        <div className="w-full max-w-sm">
          {next && (
            <p role="status" className="mb-5 rounded-control bg-info-tint px-3.5 py-2.5 text-info">
              Sign in to open that page. Your session may have ended.
            </p>
          )}
          <h1 className="text-2xl">Look around the demo</h1>
          <p className="mt-2 text-muted">
            A sample homeware business with invented customers and orders. You get your own copy to
            change, and it is deleted when you leave.
          </p>
          <button
            type="button"
            className="control control-primary mt-4 min-h-11 w-full"
            disabled={busy}
            onClick={() => demo.mutate()}
          >
            {demo.isPending ? 'Opening demo…' : 'Open the demo'}
          </button>
          <Link to="/shop/tarnwood-home" className="control mt-2.5 min-h-11 w-full">
            Visit its shop first
          </Link>
          {demo.isError && (
            <p role="alert" className="mt-2.5 text-negative">
              {demo.error.message}
            </p>
          )}

          <form onSubmit={submit} className="mt-9 border-t border-rule pt-7">
            <h2 className="text-lg">Sign in</h2>
            <label className="mt-4 block font-medium">
              Email
              <input name="email" type="email" autoComplete="username" required className={field} />
            </label>
            <label className="mt-4 block font-medium">
              Password
              <input
                ref={passwordField}
                name="password"
                type="password"
                autoComplete="current-password"
                required
                className={field}
              />
            </label>
            {signIn.isError && (
              <p role="alert" className="mt-3 text-negative">
                {signIn.error.message}
              </p>
            )}
            <button type="submit" className="control mt-5 min-h-11 w-full" disabled={busy}>
              {signIn.isPending ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
