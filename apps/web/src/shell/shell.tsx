import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, ChevronsUpDown, LogOut, Menu, X } from 'lucide-react';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  Link,
  Navigate,
  NavLink,
  Outlet,
  ScrollRestoration,
  useLocation,
  useParams,
  useSearchParams,
} from 'react-router';
import type { Jobs, LowStock, OrderQueues, Returns, Session, Workspace } from '@axis/contracts';
import { ROLE_LABELS } from '@axis/contracts/permissions';
import { get, loadSession, post, queryClient, SESSION_KEY } from '../api';
import { pickStore } from '../ui/filters';
import { Wordmark, Mark } from '../ui/logo';
import { Popup } from '../ui/popup';
import { Failed, Loading, Skeleton } from '../ui/states';
import { Toast } from '../ui/toast';
import { Alerts } from './alerts';
import { NAVIGATION, PLANNED } from './navigation';

export interface ShellContext {
  workspace: Workspace;
}

function useOnline(): boolean {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener('online', notify);
      window.addEventListener('offline', notify);
      return () => {
        window.removeEventListener('online', notify);
        window.removeEventListener('offline', notify);
      };
    },
    () => navigator.onLine,
  );
}

function WorkspaceSwitcher({ session, current }: { session: Session; current: Workspace }) {
  return (
    <Popup
      label="Workspace"
      triggerClass="eases flex w-full items-center justify-between gap-2 rounded-control border border-nav-line bg-nav-raised/60 px-2.5 py-2 text-left text-white hover:bg-nav-raised"
      panelClass="left-0 w-56 py-1.5"
      trigger={
        <>
          <span className="min-w-0">
            <span className="sr-only">Workspace: </span>
            <span className="block truncate">{current.name}</span>
            <span className="block text-xs text-nav-text">{ROLE_LABELS[current.role]}</span>
          </span>
          <ChevronsUpDown size={15} aria-hidden />
        </>
      }
    >
      {(close) => (
        <ul>
          {session.workspaces.map((item) => (
            <li key={item.slug}>
              <Link
                to={`/app/${item.slug}`}
                onClick={close}
                className="flex min-h-10 items-center justify-between px-3 hover:bg-canvas"
                aria-current={item.slug === current.slug ? 'true' : undefined}
              >
                {item.name}
                {item.slug === current.slug && <Check size={15} aria-hidden />}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Popup>
  );
}

/** Open orders and returns, stock problems and stopped jobs, from the same endpoints as the screens. */
function useBadges(workspace: Workspace, store: string | undefined) {
  const { slug, permissions } = workspace;
  const api = `/workspaces/${slug}`;
  const queues = useQuery({
    queryKey: ['order-queues', slug, store],
    queryFn: () => get<OrderQueues>(`${api}/orders/queues`, { store }),
    enabled: !!store && permissions.includes('orders:read'),
  });
  const returns = useQuery({
    queryKey: ['returns', slug, 'badge', store],
    queryFn: () => get<Returns>(`${api}/returns`, { store, limit: '1' }),
    enabled: !!store && permissions.includes('returns:read'),
  });
  const back = returns.data?.counts;
  const stock = useQuery({
    queryKey: ['stock-problems', slug, store],
    queryFn: () => get<LowStock>(`${api}/dashboard/low-stock`, { store, limit: '1' }),
    enabled: !!store && permissions.includes('overview:read'),
  });
  const jobs = useQuery({
    queryKey: ['jobs', slug, 'badge'],
    queryFn: () => get<Jobs>(`${api}/activity`, { show: 'attention', limit: '1' }),
    enabled: permissions.includes('activity:read'),
    refetchInterval: 10_000,
  });
  return {
    activity: [jobs.data?.counts.attention, 'need attention'],
    orders: [queues.data?.open, 'waiting to be sent'],
    returns: [back && back.requested + back.approved + back.received, 'not finished'],
    inventory: [stock.data?.total, 'low or out of stock'],
  } as Record<string, [number | undefined, string] | undefined>;
}

interface SideNavProps {
  session: Session;
  workspace: Workspace;
  /** Icons only between phone and desktop widths. The menu has the rest. */
  rail?: boolean;
}
function SideNav({ session, workspace, rail = false }: SideNavProps) {
  const [params] = useSearchParams();
  const store = pickStore(workspace, params.get('store'))?.slug;
  const badges = useBadges(workspace, store);
  const items = NAVIGATION.filter((item) => workspace.permissions.includes(item.permission));
  const wide = rail ? 'max-lg:hidden' : '';
  return (
    <>
      <div className={`px-3 pb-4 ${wide}`}>
        <WorkspaceSwitcher session={session} current={workspace} />
      </div>
      <nav aria-label="Main" className={`relative ml-5 pb-6 ${rail ? 'max-lg:ml-2' : ''}`}>
        <span aria-hidden className="absolute inset-y-1 left-0 w-px bg-nav-line" />
        <ul>
          {items.map(({ label, path, icon: Icon }) => {
            const [amount, meaning] = badges[path] ?? [];
            return (
              <li key={path}>
                <NavLink
                  to={`/app/${workspace.slug}/${path}${store ? `?store=${store}` : ''}`}
                  title={rail ? label : undefined}
                  className={`group relative mr-3 ml-2 flex min-h-10 items-center gap-2.5 rounded-md px-2 aria-[current=page]:bg-nav-raised aria-[current=page]:font-semibold aria-[current=page]:text-white ${rail ? 'max-lg:mr-2 max-lg:min-h-11 max-lg:justify-center' : ''}`}
                >
                  <span
                    aria-hidden
                    className={`absolute top-1/2 -left-3.5 hidden h-0.5 w-3.5 -translate-y-1/2 bg-nav-tick group-aria-[current=page]:block ${rail ? 'max-lg:-left-2 max-lg:w-2' : ''}`}
                  />
                  <Icon size={18} strokeWidth={1.75} aria-hidden />
                  <span className={rail ? 'max-lg:sr-only' : ''}>{label}</span>
                  {!!amount && (
                    <span className={`ml-auto text-[13px] font-normal tabular-nums ${wide}`}>
                      {amount}
                      <span className="sr-only"> {meaning}</span>
                    </span>
                  )}
                </NavLink>
              </li>
            );
          })}
        </ul>
        <div className={wide}>
          <h2 className="mt-6 mb-1 pl-4 font-sans text-xs font-medium tracking-normal text-nav-muted">
            Planned, not built yet
          </h2>
          <ul className="pl-4 text-[13px] text-nav-muted">
            {PLANNED.map((label) => (
              <li key={label} className="py-1.5">
                {label}
              </li>
            ))}
          </ul>
        </div>
      </nav>
    </>
  );
}

function Drawer({ session, workspace }: { session: Session; workspace: Workspace }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { pathname } = useLocation();
  useEffect(() => dialog.current?.close(), [pathname]);
  return (
    <>
      <button
        type="button"
        aria-label="Open menu"
        className="grid size-11 place-items-center rounded-control lg:hidden"
        onClick={() => dialog.current?.showModal()}
      >
        <Menu size={20} aria-hidden />
      </button>
      <dialog
        ref={dialog}
        aria-label="Menu"
        className="drawer on-dark m-0 h-dvh max-h-none w-72 max-w-[85vw] overflow-y-auto bg-nav text-nav-text"
        onClick={(event) => event.target === dialog.current && dialog.current.close()}
      >
        <div className="flex items-center justify-between py-3 pr-2 pl-5">
          <Wordmark />
          <button
            type="button"
            aria-label="Close menu"
            className="grid size-11 place-items-center rounded-control"
            onClick={() => dialog.current?.close()}
          >
            <X size={20} aria-hidden />
          </button>
        </div>
        <SideNav session={session} workspace={workspace} />
      </dialog>
    </>
  );
}

/** The visitor's own time, because it is about their session. */
const clock = (instant: string) =>
  new Date(instant).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function AccountMenu({ session }: { session: Session }) {
  const signOut = useMutation({
    mutationFn: () => post('/auth/logout'),
    onSuccess: () => {
      queryClient.setQueryData(SESSION_KEY, null);
      // Leave nothing behind for the next person on this device.
      queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== SESSION_KEY[0] });
    },
  });
  const initials = session.user.displayName
    .split(' ')
    .map((word) => word[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <Popup
      label="Account"
      triggerClass="grid size-11 place-items-center rounded-full"
      panelClass="right-0 w-64 p-1.5"
      trigger={
        <span className="grid size-9 place-items-center rounded-full bg-brand-tint text-[13px] font-semibold text-brand-strong">
          {initials}
          <span className="sr-only"> Account</span>
        </span>
      }
    >
      {() => (
        <>
          <div className="px-2.5 pt-2 pb-2.5">
            <p className="font-semibold">{session.user.displayName}</p>
            <p className="text-[13px] break-words text-muted">
              {session.demo === 'shared'
                ? 'Shared demo, read-only'
                : session.demo
                  ? `Your own copy. It is deleted at ${clock(session.expiresAt)}, or when you leave.`
                  : session.user.email}
            </p>
          </div>
          <button
            type="button"
            disabled={signOut.isPending}
            onClick={() => signOut.mutate()}
            className="flex min-h-11 w-full items-center gap-2 rounded-md px-2.5 hover:bg-canvas"
          >
            <LogOut size={16} aria-hidden />
            {session.demo ? 'Leave demo' : 'Sign out'}
          </button>
          {signOut.isError && (
            <p role="alert" className="px-2.5 pb-2 text-[13px] text-negative">
              {signOut.error.message}
            </p>
          )}
        </>
      )}
    </Popup>
  );
}

function ShellSkeleton() {
  return (
    <Loading label="Loading workspace">
      <div className="min-h-dvh sm:pl-17 lg:pl-60">
        <div className="fixed inset-y-0 left-0 hidden w-17 bg-nav sm:block lg:w-60" />
        <div className="h-16 border-b border-line bg-panel" />
        <div className="space-y-6 p-4 sm:p-8">
          <Skeleton className="h-8 w-44" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-80 w-full" />
        </div>
      </div>
    </Loading>
  );
}

function FullPage({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto flex min-h-dvh max-w-xl flex-col p-6">{children}</main>;
}

export default function Shell() {
  const { workspaceSlug = '' } = useParams();
  const location = useLocation();
  const online = useOnline();
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: loadSession, staleTime: Infinity });
  const workspace = useQuery({
    queryKey: ['workspace', workspaceSlug],
    queryFn: () => get<Workspace>(`/workspaces/${encodeURIComponent(workspaceSlug)}`),
    // Asked for together with the session, so the page is ready one round trip sooner.
    enabled: session.data !== null,
  });

  if (session.data === null) {
    const next = location.pathname + location.search;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  if (session.isError) {
    return (
      <FullPage>
        <Failed error={session.error} retry={() => void session.refetch()} what="your session" />
      </FullPage>
    );
  }
  if (workspace.isError && !workspace.data) {
    return (
      <FullPage>
        <Failed
          error={workspace.error}
          retry={() => void workspace.refetch()}
          what="this workspace"
        />
        <Link to="/app" className="pb-10 pl-5 font-medium text-brand-strong underline">
          Go to your workspace
        </Link>
      </FullPage>
    );
  }
  if (!session.data || !workspace.data) return <ShellSkeleton />;

  const context: ShellContext = { workspace: workspace.data };
  return (
    <div className="min-h-dvh sm:pl-17 lg:pl-60">
      <ScrollRestoration />
      <Toast />
      <a
        href="#main"
        className="sr-only z-50 rounded-control bg-panel px-4 py-3 font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <aside className="on-dark fixed inset-y-0 left-0 z-20 hidden w-17 overflow-y-auto bg-nav text-nav-text sm:block lg:w-60">
        <div className="px-5 pt-5 pb-5 max-lg:hidden">
          <Wordmark />
        </div>
        <div className="grid h-16 place-items-center text-white lg:hidden">
          <Mark size={22} />
        </div>
        <SideNav rail session={session.data} workspace={workspace.data} />
      </aside>
      <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b border-line bg-panel px-2 sm:h-16 sm:px-6 lg:px-8">
        <Drawer session={session.data} workspace={workspace.data} />
        <p className="truncate font-medium">{workspace.data.name}</p>
        <span className="flex-1" />
        {workspace.data.demo && (
          <span className="rounded-[5px] bg-info-tint px-2 py-1 text-[12.5px] font-medium whitespace-nowrap text-info">
            Demo data
          </span>
        )}
        <Alerts workspace={workspace.data} />
        <AccountMenu session={session.data} />
      </header>
      {!online && (
        <p role="status" className="bg-caution-tint px-4 py-2.5 text-caution sm:px-6 lg:px-8">
          You are offline. Figures on this page may be out of date.
        </p>
      )}
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto max-w-[1680px] px-4 pt-4 pb-12 outline-none sm:px-6 sm:pt-6 lg:px-8"
      >
        <Outlet context={context} />
      </main>
    </div>
  );
}
