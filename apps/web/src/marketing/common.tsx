import { useQuery } from '@tanstack/react-query';
import { FlaskConical, RadioTower } from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import type { ConsentRule, Provider } from '@axis/commerce-domain';
import type { Source, Sources, Store } from '@axis/contracts';
import { get } from '../api';
import { pickStore, Select, StorePicker, useParamsState } from '../ui/filters';
import { Load } from '../ui/load';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Empty, Loading, Skeleton } from '../ui/states';

export const PROVIDER_NAMES: Record<Provider, string> = {
  firstParty: 'AXIS event store',
  metaSimulator: 'Simulated Meta pixel',
};
export const CONSENT_NAMES: Record<ConsentRule, string> = {
  analytics: 'Visits',
  marketing: 'Advertising',
  both: 'Visits and advertising',
};
/** Fresh enough to watch a shop visit arrive. */
export const REFRESH = 10_000;

const TABS = [
  ['events', 'Events'],
  ['funnel', 'Funnel'],
  ['pixels', 'Sources'],
] as const;

export function useSources(store: string) {
  const { workspace, api } = useWorkspace();
  return useQuery({
    queryKey: ['sources', workspace.slug, store],
    queryFn: () => get<Sources>(`${api}/pixel-configs`, { store }),
  });
}

export function Simulated({ provider }: { provider: Provider | null }) {
  return (
    <p className="flex items-start gap-2.5 rounded-control border border-info/25 bg-info-tint px-4 py-2.5 text-info">
      <FlaskConical size={17} className="mt-0.5 shrink-0" aria-hidden />
      <span>
        <b className="font-semibold">Simulated.</b>{' '}
        {provider === 'firstParty'
          ? 'Events are kept inside AXIS and passed on to nobody.'
          : 'Events stay inside AXIS and nothing is sent to Meta.'}
      </span>
    </p>
  );
}

interface FrameProps {
  title: string;
  what: string;
  /** Beside the title. `source` is null while loading or when there is none. */
  controls: (store: Store, source: Source | null) => ReactNode;
  children: (store: Store, source: Source) => ReactNode;
}
/** Header, tabs and source choice shared by the screens that read one source. */
export function SourceFrame({ title, what, controls, children }: FrameProps) {
  const { can } = useWorkspace();
  if (!can('pixels:read')) return <NoAccess title={title} what="pixels and events" />;
  return <Framed {...{ title, what, controls, children }} />;
}
function Framed({ title, what, controls, children }: FrameProps) {
  const { workspace } = useWorkspace();
  const { get: param, update } = useParamsState();
  const store = pickStore(workspace, param('store'));
  const sources = useSources(store?.slug ?? '');
  if (!store) return <NoStore />;
  const items = sources.data?.items ?? [];
  const source =
    items.find((item) => item.id === param('source')) ??
    items.find((item) => item.provider === 'metaSimulator') ??
    items[0] ??
    null;
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title={title}
        detail={`${store.name}, ${store.timezone.replaceAll('_', ' ')} time`}
      >
        <StoreChoice store={store} />
        {source && (
          <Select
            label="Source"
            icon={RadioTower}
            className="max-sm:min-w-[40%] max-sm:flex-1"
            value={source.id}
            options={items.map((item) => ({ value: item.id, label: item.name }))}
            onChange={(id) => update({ source: id, open: undefined })}
          />
        )}
        {controls(store, source)}
      </PageHeader>
      <MarketingTabs store={store.slug} source={source?.id} />
      <Load
        query={sources}
        what={what}
        skeleton={
          <Loading label={`Loading ${what}`}>
            <Skeleton className="h-96 w-full" />
          </Loading>
        }
      >
        {() =>
          source ? (
            <div className="space-y-4 sm:space-y-5">
              <Simulated provider={source.provider} />
              {children(store, source)}
            </div>
          ) : (
            <div className="rounded-panel border border-line bg-panel">
              <NoSources store={store} />
            </div>
          )
        }
      </Load>
    </div>
  );
}

export function StoreChoice({ store }: { store: Store }) {
  const { workspace } = useWorkspace();
  const { update } = useParamsState();
  return (
    <StorePicker
      className="max-sm:min-w-[40%] max-sm:flex-1"
      stores={workspace.stores}
      value={store.slug}
      onChange={(slug) => update({ store: slug, source: undefined, open: undefined })}
    />
  );
}

export const NoStore = () => (
  <Empty title="No stores yet">Events appear once this workspace has a store.</Empty>
);

export function NoSources({ store }: { store: Store }) {
  return (
    <Empty title="No tracking sources">
      {store.type === 'imported'
        ? `${store.name} is imported, so AXIS never sees its visitors and has no events to show.`
        : 'Add a source under Sources to start collecting events.'}
    </Empty>
  );
}

export function MarketingTabs({ store, source }: { store: string; source?: string | undefined }) {
  const { app } = useWorkspace();
  const query = new URLSearchParams({ store, ...(source ? { source } : {}) });
  return (
    <nav aria-label="Pixels and events" className="flex gap-5 border-b border-rule">
      {TABS.map(([path, label]) => (
        <NavLink
          key={path}
          end
          to={`${app}/marketing/${path}?${query}`}
          className="tab -mb-px inline-flex items-center"
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
