import { useQuery } from '@tanstack/react-query';
import { FileUp, Unplug } from 'lucide-react';
import { Link } from 'react-router';
import type { Integrations } from '@axis/contracts';
import { get } from '../api';
import { count, dateTime, plural } from '../format';
import { pace, PROBLEM_NAMES } from '../activity/common';
import { Load } from '../ui/load';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { Empty, SkeletonRows } from '../ui/states';
import { Tag } from '../ui/status';
import { SimulatedNote, StateTag } from './common';

export default function IntegrationsPage() {
  const { can } = useWorkspace();
  return can('integrations:read') ? (
    <IntegrationList />
  ) : (
    <NoAccess title="Integrations" what="integrations" />
  );
}

function IntegrationList() {
  const { workspace, api, app, can } = useWorkspace();
  const integrations = useQuery({
    queryKey: ['integrations', workspace.slug],
    queryFn: () => get<Integrations>(`${api}/integrations`),
    refetchInterval: ({ state }) => pace(!!state.data?.items.some((item) => item.waiting)),
  });
  const canImport = can('imports:write') && workspace.stores.some((s) => s.type === 'native');
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader title="Integrations" detail="Where orders and stock come from.">
        {canImport && (
          <Link to={`${app}/integrations/imports`} className="control max-sm:flex-1">
            <FileUp size={16} aria-hidden />
            Import an order file
          </Link>
        )}
      </PageHeader>
      <Load
        query={integrations}
        what="integrations"
        skeleton={
          <div className="rounded-panel border border-line bg-panel">
            <SkeletonRows label="Loading integrations" rows={6} />
          </div>
        }
      >
        {(data) => (
          <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[3fr_2fr]">
            <div className="min-w-0 space-y-4 sm:space-y-5">
              {data.items.length > 0 && (
                <SimulatedNote>
                  The other shop below lives inside AXIS. No real shop is contacted.
                </SimulatedNote>
              )}
              <Panel title="Other shops">
                {data.items.length ? (
                  <ul>
                    {data.items.map((item) => (
                      <Shop key={item.id} item={item} />
                    ))}
                  </ul>
                ) : (
                  <Empty title="No other shop is connected">
                    Stores of this workspace take their orders inside AXIS.
                  </Empty>
                )}
              </Panel>
              <Panel
                title="Real WooCommerce shops"
                aside={
                  <Tag tone="neutral" icon={Unplug}>
                    Not connected
                  </Tag>
                }
              >
                <div className="max-w-[70ch] space-y-2 px-4 pb-4 text-muted sm:px-5 sm:pb-5">
                  <p>
                    Adapter implemented, simulator tested, external sandbox not verified. It reads
                    orders, products and stock levels, and has no way to change anything in a shop.
                  </p>
                  <p>
                    Connecting one needs the owner's approval, an address on the approved list and
                    keys kept outside AXIS. This version has no field for them.
                  </p>
                </div>
              </Panel>
            </div>
            <Panel title="Stores inside AXIS">
              {data.native.length ? (
                <ul>
                  {data.native.map(({ store, shopOpen, shopOrders, importedOrders }) => (
                    <li key={store.slug} className="border-t border-line px-4 py-3.5 sm:px-5">
                      <p className="font-medium">{store.name}</p>
                      <p className="text-muted">
                        {shopOpen
                          ? `${plural(shopOrders, 'order')} from the demo shop`
                          : 'The demo shop is closed'}
                        , {count(importedOrders)} from files.
                      </p>
                      {can('imports:write') && (
                        <Link
                          className="link inline-flex min-h-8 items-center max-sm:min-h-11"
                          to={`${app}/integrations/imports?store=${store.slug}`}
                        >
                          Order files of {store.name}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title="None">Every store of this workspace is imported.</Empty>
              )}
            </Panel>
          </div>
        )}
      </Load>
    </div>
  );
}

function Shop({ item }: { item: Integrations['items'][number] }) {
  const { workspace, app } = useWorkspace();
  const timezone = workspace.stores.find((s) => s.slug === item.store.slug)?.timezone ?? 'UTC';
  return (
    <li className="border-t border-line px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link
          className="link text-[15px] font-semibold max-sm:min-h-11 max-sm:content-center"
          to={`${app}/integrations/${item.id}`}
        >
          {item.name}
        </Link>
        <StateTag state={item.state} />
      </div>
      <dl className="mt-2 grid gap-x-8 gap-y-2 min-[520px]:grid-cols-3">
        <div>
          <dt className="text-[13px] text-muted">Last successful sync</dt>
          <dd className={item.stale ? 'text-caution' : ''}>
            {item.lastSyncAt ? dateTime(item.lastSyncAt, timezone) : 'Never'}
            {item.stale && item.lastSyncAt && ', over 24 hours ago'}
          </dd>
        </div>
        <div>
          <dt className="text-[13px] text-muted">Orders in AXIS</dt>
          <dd>{count(item.orders)}</dd>
        </div>
        <div>
          <dt className="text-[13px] text-muted">Background jobs</dt>
          <dd>
            {item.stopped ? (
              <Link className="link" to={`${app}/activity?show=attention`}>
                {count(item.stopped)} stopped
              </Link>
            ) : (
              'None stopped'
            )}
            , {count(item.waiting)} under way
          </dd>
        </div>
      </dl>
      {item.problem && (
        <p className="mt-2.5 text-negative">
          Last sync failed: {PROBLEM_NAMES[item.problem.category].toLowerCase()}.
        </p>
      )}
    </li>
  );
}
