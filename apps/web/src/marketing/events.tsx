import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Clock, ListFilter, Zap } from 'lucide-react';
import { Link } from 'react-router';
import { addDays, DELIVERY_STATES, EVENT_NAMES } from '@axis/commerce-domain';
import type {
  Diagnostics,
  Funnel,
  Source,
  Store,
  TrackedEvent,
  TrackedEvents,
} from '@axis/contracts';
import { get } from '../api';
import { clock, dateTime, money, plural } from '../format';
import { FilterBar, oneOf, Select, useParamsState } from '../ui/filters';
import { Load } from '../ui/load';
import { Modal } from '../ui/modal';
import { useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { Empty, Skeleton, SkeletonRows } from '../ui/states';
import { useDesktop } from '../ui/use-width';
import { REFRESH, SourceFrame } from './common';
import { FunnelBars } from './funnel-bars';
import { Inspector, useEvent } from './inspector';
import { ResultTag } from './result';
import { Stream, StreamLegend } from './stream';

const HOURS = [
  { value: '1', label: 'Last hour' },
  { value: '6', label: 'Last 6 hours' },
  { value: '24', label: 'Last 24 hours' },
  { value: '168', label: 'Last 7 days' },
] as const;
const STATES = {
  delivered: 'Delivered',
  blocked: 'Blocked',
  failed: 'Failed',
  queued: 'Waiting',
} as const;
const FUNNEL_DAYS = 14;

export default function EventsPage() {
  const { get: param, update } = useParamsState();
  const hours = readHours(param('hours'));
  return (
    <SourceFrame
      title="Pixels and events"
      what="events"
      controls={(_, source) =>
        source && (
          <Select
            label="Time"
            icon={Clock}
            className="max-sm:w-full"
            value={hours}
            options={HOURS}
            onChange={(value) => update({ hours: value, open: undefined })}
          />
        )
      }
    >
      {(store, source) => <Events key={source.id} {...{ store, source, hours }} />}
    </SourceFrame>
  );
}
const readHours = (value: string | undefined) =>
  oneOf(
    value,
    HOURS.map((item) => item.value),
  ) ?? '24';

function Events({ store, source, hours }: { store: Store; source: Source; hours: string }) {
  const { workspace, api, app } = useWorkspace();
  const { get: param, update } = useParamsState();
  const desktop = useDesktop();
  const event = oneOf(param('event'), EVENT_NAMES);
  const state = oneOf(param('state'), DELIVERY_STATES);
  const open = /^[0-9a-f]{24}$/.test(param('open') ?? '') ? param('open') : undefined;
  const window = { source: source.id, hours };

  const diagnostics = useQuery({
    queryKey: ['diagnostics', workspace.slug, window],
    queryFn: () => get<Diagnostics>(`${api}/tracking/diagnostics`, window),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH,
  });
  const query = { ...window, event, state };
  const events = useInfiniteQuery({
    queryKey: ['tracked-events', workspace.slug, query],
    queryFn: ({ pageParam }) =>
      get<TrackedEvents>(`${api}/tracking/events`, { ...query, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH,
  });
  const period = { from: addDays(store.today, 1 - FUNNEL_DAYS), to: store.today };
  const funnel = useQuery({
    queryKey: ['funnel', workspace.slug, source.id, period],
    queryFn: () => get<Funnel>(`${api}/tracking/funnel`, { source: source.id, ...period }),
  });

  const shown = open ?? events.data?.pages[0]?.items[0]?.id;
  const select = (id: string) => update({ open: id });
  const clear = () => update({ event: undefined, state: undefined });
  const funnelLink = `${app}/marketing/funnel?${new URLSearchParams({ store: store.slug, source: source.id })}`;

  return (
    <>
      <Panel
        title="Event stream"
        aside={diagnostics.data && <StreamLegend data={diagnostics.data} />}
      >
        <Load
          query={diagnostics}
          what="the event stream"
          skeleton={<Skeleton className="mx-5 mb-5 h-44" />}
        >
          {(data) => (
            <Stream
              data={data}
              provider={source.provider}
              timezone={store.timezone}
              selected={desktop ? shown : open}
              onSelect={select}
            />
          )}
        </Load>
      </Panel>
      <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_390px]">
        <Panel title="Events" aside={diagnostics.data && <Totals data={diagnostics.data} />}>
          <div className="border-t border-line">
            <FilterBar search={null} active={[event, state].filter(Boolean).length} onClear={clear}>
              <Select
                label="Event"
                icon={Zap}
                set={!!event}
                value={event ?? ''}
                options={[
                  { value: '', label: 'Any event' },
                  ...EVENT_NAMES.map((value) => ({ value, label: value })),
                ]}
                onChange={(value) => update({ event: value, open: undefined })}
              />
              <Select
                label="Result"
                icon={ListFilter}
                set={!!state}
                value={state ?? ''}
                options={[
                  { value: '', label: 'Any result' },
                  ...Object.entries(STATES).map(([value, label]) => ({ value, label })),
                ]}
                onChange={(value) => update({ state: value, open: undefined })}
              />
            </FilterBar>
          </div>
          <Load
            query={events}
            what="events"
            skeleton={<SkeletonRows label="Loading events" rows={8} />}
          >
            {(data) => {
              const rows = data.pages.flatMap((page) => page.items);
              if (!rows.length) {
                return (
                  <Empty title="No events here">
                    {event || state ? (
                      <button type="button" className="link" onClick={clear}>
                        Clear filters
                      </button>
                    ) : (
                      'Choose a longer time, or visit the demo shop and say yes to its privacy question.'
                    )}
                  </Empty>
                );
              }
              return (
                <>
                  <EventRows
                    {...{ rows, store, source, hours }}
                    selected={desktop ? shown : undefined}
                    onSelect={select}
                  />
                  {events.hasNextPage && (
                    <div className="border-t border-line px-4 py-3 sm:px-5">
                      <button
                        type="button"
                        className="control control-small"
                        disabled={events.isFetchingNextPage}
                        onClick={() => void events.fetchNextPage()}
                      >
                        {events.isFetchingNextPage ? 'Loading…' : 'Show older events'}
                      </button>
                    </div>
                  )}
                </>
              );
            }}
          </Load>
        </Panel>
        <div className="space-y-4 sm:space-y-5">
          {desktop && shown && <InspectorPanel id={shown} />}
          <Panel
            title="Funnel"
            aside={
              <Link className="link inline-flex items-center max-sm:min-h-11" to={funnelLink}>
                Open funnel
              </Link>
            }
          >
            <p className="px-4 pb-3 text-[13px] text-muted sm:px-5">
              Visits that agreed, last {FUNNEL_DAYS} days
            </p>
            <Load query={funnel} what="the funnel" skeleton={<SkeletonRows label="Loading" />}>
              {(data) => <FunnelBars steps={data.steps} />}
            </Load>
          </Panel>
        </div>
      </div>
      {!desktop && open && (
        <InspectorDialog id={open} onClose={() => update({ open: undefined })} />
      )}
    </>
  );
}

function Totals({ data }: { data: Diagnostics }) {
  const { browser, server, repeated } = data.arrivals;
  return (
    <p className="text-[13px] text-muted">
      {plural(data.events, 'event')} from {plural(browser + server, 'arrival')}
      {repeated > 0 && `, ${plural(repeated, 'repeat')} not counted`}
    </p>
  );
}

const useName = (id: string) => useEvent(id).data?.name ?? 'Event';
function InspectorPanel({ id }: { id: string }) {
  return (
    <Panel title={useName(id)}>
      <Inspector id={id} />
    </Panel>
  );
}
function InspectorDialog({ id, onClose }: { id: string; onClose: () => void }) {
  return (
    <Modal title={useName(id)} onClose={onClose}>
      <div className="-mx-4 sm:-mx-5">
        <Inspector id={id} />
      </div>
    </Modal>
  );
}

interface RowsProps {
  rows: TrackedEvent[];
  store: Store;
  source: Source;
  hours: string;
  selected: string | undefined;
  onSelect: (id: string) => void;
}
function EventRows({ rows, store, source, hours, selected, onSelect }: RowsProps) {
  // Dates need the room. The inspector always shows the whole ID.
  const long = Number(hours) > 24;
  const time = (row: TrackedEvent) =>
    long ? dateTime(row.at, store.timezone) : clock(row.at, store.timezone, true);
  const arrived = ({ browser, server, repeats }: TrackedEvent) =>
    (browser && server ? 'Browser\u00a0+\u00a0server' : browser ? 'Browser' : 'Server') +
    (repeats ? `, ${plural(repeats, 'repeat')}` : '');
  const value = (row: TrackedEvent) =>
    row.valueMinor === null ? '' : money(row.valueMinor, store.currency);
  const button = (row: TrackedEvent) => (
    <button
      type="button"
      className="link after:absolute after:inset-0"
      aria-current={row.id === selected ? 'true' : undefined}
      aria-label={`${row.name} at ${time(row)}`}
      onClick={() => onSelect(row.id)}
    >
      {row.name}
    </button>
  );
  return (
    <div className="@container">
      <table className="grid-table hidden @min-[660px]:table">
        <thead>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">Event</th>
            {!long && (
              <th scope="col" className="@max-[720px]:hidden">
                Event ID
              </th>
            )}
            <th scope="col">Arrived from</th>
            <th scope="col" className="num">
              Value
            </th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((row) => (
            <tr
              key={row.id}
              className={`relative hover:bg-canvas ${row.id === selected ? 'bg-brand-tint/60' : ''}`}
            >
              <td className="whitespace-nowrap text-muted">{time(row)}</td>
              <th scope="row" className="font-semibold">
                {button(row)}
                {row.test && <span className="pl-1.5 font-normal text-muted">Test</span>}
              </th>
              {!long && (
                <td className="text-muted @max-[720px]:hidden">{row.eventId.slice(0, 8)}</td>
              )}
              <td>{arrived(row)}</td>
              <td className="num">{value(row)}</td>
              <td>
                <ResultTag result={row} provider={source.provider} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="@min-[660px]:hidden">
        {rows.map((row) => (
          <li
            key={row.id}
            className={`relative border-b border-line px-4 py-3 last:border-0 hover:bg-canvas sm:px-5 ${row.id === selected ? 'bg-brand-tint/60' : ''}`}
          >
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">
                {button(row)}
                {row.test && <span className="pl-1.5 font-normal text-muted">Test</span>}
              </span>
              <span className="text-[13px] text-muted tabular-nums">{time(row)}</span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <ResultTag result={row} provider={source.provider} />
              <span className="text-[13px] text-muted">
                {arrived(row)}
                {value(row) && `, ${value(row)}`}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
