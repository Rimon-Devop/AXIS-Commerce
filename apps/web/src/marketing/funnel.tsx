import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Fragment } from 'react';
import type { Funnel, Source } from '@axis/contracts';
import { get } from '../api';
import { count, dayRange, money } from '../format';
import { readFilters } from '../overview/filters';
import { useParamsState } from '../ui/filters';
import { Load } from '../ui/load';
import { useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { PeriodPicker } from '../ui/period-picker';
import { SkeletonRows } from '../ui/states';
import { CONSENT_NAMES, SourceFrame } from './common';
import { FunnelBars } from './funnel-bars';

export default function FunnelPage() {
  const { workspace } = useWorkspace();
  const { params, update } = useParamsState();
  const filters = readFilters(params, workspace.stores, 14);
  return (
    <SourceFrame
      title="Funnel"
      what="the funnel"
      controls={(store, source) =>
        source &&
        filters && (
          <PeriodPicker
            from={filters.from}
            to={filters.to}
            today={store.today}
            onChange={(from, to) => update({ from, to })}
          />
        )
      }
    >
      {(_, source) => filters && <Steps source={source} from={filters.from} to={filters.to} />}
    </SourceFrame>
  );
}

const LEFT_OUT: [keyof Funnel['leftOut'], string][] = [
  ['consent', 'Blocked, no consent'],
  ['paused', 'Blocked, source paused'],
  ['eventOff', 'Blocked, event is off'],
  ['failed', 'Failed deliveries'],
  ['queued', 'Waiting for delivery'],
  ['repeated', 'Repeated arrivals'],
  ['tests', 'Tests from AXIS'],
];

function Steps({ source, from, to }: { source: Source; from: string; to: string }) {
  const { workspace, api } = useWorkspace();
  const query = { source: source.id, from, to };
  const funnel = useQuery({
    queryKey: ['funnel', workspace.slug, source.id, { from, to }],
    queryFn: () => get<Funnel>(`${api}/tracking/funnel`, query),
    placeholderData: keepPreviousData,
  });
  return (
    <Load query={funnel} what="the funnel" skeleton={<SkeletonRows label="Loading the funnel" />}>
      {(data) => (
        <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_390px]">
          <Panel
            title="Visits by step"
            aside={
              <span className="text-[13px] text-muted">
                {dayRange(data.period.from, data.period.to)}
              </span>
            }
          >
            <p className="max-w-prose px-4 pb-4 text-muted sm:px-5">
              {workspace.demo && 'Demo data. '}
              Only visits whose visitor allowed {CONSENT_NAMES[source.consent].toLowerCase()}, and
              only events delivered to {source.name}. A visit counts for every step up to the
              furthest one it reached.
            </p>
            <FunnelBars steps={data.steps} full />
          </Panel>
          <div className="space-y-4 sm:space-y-5">
            <Panel title="Purchases">
              <dl className="grid grid-cols-2 gap-4 px-4 pb-4 sm:px-5 sm:pb-5">
                <div>
                  <dt className="text-muted">Purchases</dt>
                  <dd className="font-display text-xl font-bold tabular-nums">
                    {count(data.purchases.count)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Value</dt>
                  <dd className="font-display text-xl font-bold tabular-nums">
                    {money(data.purchases.valueMinor, data.currency)}
                  </dd>
                </div>
              </dl>
              <p className="px-4 pb-4 text-[13px] text-muted sm:px-5">
                Goods after discounts, taken from the orders and never from the browser. Orders of
                visitors who said no are in Sales, not here.
              </p>
            </Panel>
            <Panel title="Not counted">
              <dl className="grid grid-cols-[1fr_auto] gap-y-2 px-4 pb-4 sm:px-5 sm:pb-5">
                {LEFT_OUT.map(([key, label]) => (
                  <Fragment key={key}>
                    <dt className="text-muted">{label}</dt>
                    <dd className="text-right tabular-nums">{count(data.leftOut[key])}</dd>
                  </Fragment>
                ))}
              </dl>
            </Panel>
          </div>
        </div>
      )}
    </Load>
  );
}
