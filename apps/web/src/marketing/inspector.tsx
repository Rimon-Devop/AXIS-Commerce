import { useQuery } from '@tanstack/react-query';
import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { TrackedEventDetail } from '@axis/contracts';
import { get } from '../api';
import { clock, dateTime } from '../format';
import { FormError, useCommand } from '../ui/form';
import { Load } from '../ui/load';
import { useWorkspace } from '../ui/page';
import { SkeletonRows } from '../ui/states';
import { announce } from '../ui/toast';
import { REFRESH } from './common';
import { ResultTag } from './result';

export function useEvent(id: string | undefined) {
  const { workspace, api } = useWorkspace();
  return useQuery({
    queryKey: ['tracked-event', workspace.slug, id],
    queryFn: () => get<TrackedEventDetail>(`${api}/tracking/events/${id}`),
    enabled: !!id,
    refetchInterval: REFRESH,
  });
}

export function Inspector({ id }: { id: string }) {
  const event = useEvent(id);
  return (
    <Load
      query={event}
      what="this event"
      skeleton={<SkeletonRows label="Loading the event" rows={6} />}
    >
      {(data) => <Details event={data} />}
    </Load>
  );
}

const answer = (yes: boolean) => (yes ? 'yes' : 'no');

function Details({ event }: { event: TrackedEventDetail }) {
  const { app, can } = useWorkspace();
  const time = (at: string) => clock(at, event.timezone, true);
  const facts: [string, ReactNode][] = [
    ['Event ID', <span className="break-all">{event.eventId}</span>],
    ['Happened', dateTime(event.at, event.timezone)],
    [
      'Arrived from',
      <ul>
        {event.arrivals.map((arrival, i) => (
          <li key={i}>
            {arrival.from === 'browser' ? 'Browser' : 'Server'} at {time(arrival.at)}
            {arrival.repeated && ', repeat not counted'}
          </li>
        ))}
      </ul>,
    ],
    [
      'Visitor allowed',
      `Visits ${answer(event.consent.analytics)}, advertising ${answer(event.consent.marketing)}`,
    ],
  ];
  if (event.order) {
    facts.push([
      'Order',
      <Link className="link" to={`${app}/orders/${event.order.id}`}>
        {event.order.orderNo}
      </Link>,
    ]);
  }
  return (
    <div className="space-y-4 px-4 pb-4 sm:px-5 sm:pb-5">
      {event.test && (
        <p className="text-muted">A test sent from AXIS. It is never counted in the funnel.</p>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        {facts.map(([label, value]) => (
          <Fragment key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0">{value}</dd>
          </Fragment>
        ))}
      </dl>
      <div>
        <h3 className="mb-1.5 font-semibold">What each source got</h3>
        <ul className="divide-y divide-line border-y border-line">
          {event.deliveries.map((delivery) => (
            <Delivery key={delivery.id} {...{ delivery, time }} canRetry={can('pixels:write')} />
          ))}
        </ul>
      </div>
      <div>
        <h3 className="mb-1.5 font-semibold">Content</h3>
        {event.payload ? (
          <pre className="break-words whitespace-pre-wrap rounded-control border border-line bg-canvas px-3.5 py-3 font-mono text-[12.5px] leading-relaxed">
            {JSON.stringify(event.payload, null, 2)}
          </pre>
        ) : (
          <p className="text-muted">
            Nothing was kept. The visitor did not agree, so only the decision is recorded.
          </p>
        )}
      </div>
    </div>
  );
}

function Delivery({
  delivery,
  time,
  canRetry,
}: {
  delivery: TrackedEventDetail['deliveries'][number];
  time: (at: string) => string;
  canRetry: boolean;
}) {
  const { api } = useWorkspace();
  const { source, attempts, nextInSeconds } = delivery;
  const retry = useCommand({
    path: `${api}/tracking/deliveries/${delivery.id}/retry`,
    onSuccess: () => announce('Tried again'),
  });
  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="font-medium">{source.name}</span>
        <ResultTag
          provider={source.provider}
          result={{ state: delivery.state, reason: delivery.reason, attempts: attempts.length }}
        />
      </div>
      {attempts.length > 0 && (
        <ol className="mt-1 text-[13px] text-muted">
          {attempts.map((attempt, i) => (
            <li key={i}>
              {time(attempt.at)} {attempt.answer}
            </li>
          ))}
        </ol>
      )}
      {nextInSeconds !== null && (
        <p className="mt-1 text-[13px] text-caution">
          {nextInSeconds ? `Next try in about ${nextInSeconds} seconds.` : 'Next try is due now.'}
        </p>
      )}
      {delivery.canRetry && canRetry && (
        <button
          type="button"
          className="control control-small mt-2"
          disabled={retry.isPending}
          onClick={() => retry.mutate({ attempts: attempts.length })}
        >
          {retry.isPending ? 'Trying…' : 'Try again now'}
        </button>
      )}
      {retry.error && (
        <div className="mt-2">
          <FormError error={retry.error} />
        </div>
      )}
    </li>
  );
}
