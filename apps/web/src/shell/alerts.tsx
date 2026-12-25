import { useQuery } from '@tanstack/react-query';
import { Bell, Info, OctagonAlert, TriangleAlert } from 'lucide-react';
import { useNavigate } from 'react-router';
import type { NotificationItem, Notifications, Workspace } from '@axis/contracts';
import type { Permission } from '@axis/contracts/permissions';
import { get } from '../api';
import { dateTime, plural } from '../format';
import { FormError, useCommand } from '../ui/form';
import { Load } from '../ui/load';
import { Popup } from '../ui/popup';
import { Empty, SkeletonRows } from '../ui/states';

const ICONS = {
  critical: [OctagonAlert, 'text-negative', 'Urgent'],
  warning: [TriangleAlert, 'text-caution', 'Warning'],
  info: [Info, 'text-info', 'For information'],
} as const;

/** Where an alert leads, and who may go there. */
function targetOf({ target, store }: NotificationItem): [string, Permission] {
  if (target.kind === 'job') return [`activity/${target.id}`, 'activity:read'];
  if (target.kind === 'summary') return ['automations', 'activity:read'];
  const query = new URLSearchParams({ ...(store ? { store } : {}), q: target.id });
  return [`inventory?${query}`, 'inventory:read'];
}

export function Alerts({ workspace }: { workspace: Workspace }) {
  const alerts = useQuery({
    queryKey: ['notifications', workspace.slug],
    queryFn: () => get<Notifications>(`/workspaces/${workspace.slug}/notifications`),
    refetchInterval: 10_000,
  });
  const unread = alerts.data?.unread ?? 0;
  return (
    <Popup
      label="Alerts"
      triggerLabel={unread ? `Alerts, ${unread} unread` : 'Alerts'}
      triggerClass="relative grid size-11 place-items-center rounded-full hover:bg-canvas"
      panelClass="right-0 max-h-[70dvh] w-[min(23rem,calc(100vw-4.5rem))] overflow-y-auto"
      trigger={
        <>
          <Bell size={19} aria-hidden />
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute top-1 right-0.5 min-w-4.5 rounded-full bg-negative px-1 text-center text-[11px] leading-4.5 font-semibold text-white tabular-nums"
            >
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </>
      }
    >
      {(close) => (
        <Load
          query={alerts}
          what="alerts"
          skeleton={<SkeletonRows label="Loading alerts" rows={3} />}
        >
          {({ items }) =>
            items.length ? (
              <>
                <p className="border-b border-line px-4 py-2.5 text-[13px] text-muted">
                  {unread ? `${plural(unread, 'unread alert')}. ` : 'All read. '}
                  Alerts are shown here only, never by email or SMS.
                </p>
                <ul>
                  {items.map((item) => (
                    <Alert key={item.id} {...{ item, workspace, close }} />
                  ))}
                </ul>
              </>
            ) : (
              <Empty title="No alerts">
                Products running low and jobs that stop will be listed here.
              </Empty>
            )
          }
        </Load>
      )}
    </Popup>
  );
}

function Alert(props: { item: NotificationItem; workspace: Workspace; close: () => void }) {
  const { item, workspace, close } = props;
  const navigate = useNavigate();
  const [Icon, tone, meaning] = ICONS[item.severity];
  const timezone = workspace.stores[0]?.timezone ?? 'UTC';
  const [path, permission] = targetOf(item);
  const opens = workspace.permissions.includes(permission);
  const marks = !item.read && workspace.permissions.includes('notifications:write');
  const read = useCommand({
    path: `/workspaces/${workspace.slug}/notifications/${item.id}/read`,
    onSuccess: () => undefined,
  });
  const content = (
    <>
      <Icon size={17} className={`mt-0.5 shrink-0 ${tone}`} aria-hidden />
      <span className="min-w-0">
        <span className={`block break-words ${item.read ? '' : 'font-semibold'}`}>
          <span className="sr-only">{meaning}: </span>
          {item.title}
          {!item.read && <span className="sr-only"> (unread)</span>}
        </span>
        <span className="block text-[13px] break-words text-muted">{item.body}</span>
        <span className="block text-[12.5px] text-muted">{dateTime(item.at, timezone)}</span>
      </span>
    </>
  );
  const shape = 'flex w-full gap-2.5 px-4 py-3 text-left';
  return (
    <li className="border-b border-line last:border-0">
      {opens || marks ? (
        <button
          type="button"
          className={`${shape} hover:bg-canvas`}
          onClick={() => {
            if (marks) read.mutate({ read: true });
            if (!opens) return;
            close();
            void navigate(`/app/${workspace.slug}/${path}`);
          }}
        >
          {content}
        </button>
      ) : (
        <div className={shape}>{content}</div>
      )}
      <FormError error={read.error} />
    </li>
  );
}
