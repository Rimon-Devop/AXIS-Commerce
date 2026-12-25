import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import type { CustomerDetail } from '@axis/contracts';
import { get } from '../api';
import { count, dateTime, money } from '../format';
import { OrderRows } from '../orders/order-table';
import { NotFound } from '../pages/not-found';
import { isMissing } from '../ui/missing';
import { Notes } from '../ui/notes';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { Failed, Loading, Skeleton } from '../ui/states';
import { Timeline } from '../ui/timeline';
import { TagEditor } from './tags';

export default function CustomerPage() {
  const { id = '' } = useParams();
  const { workspace, api, can } = useWorkspace();
  const customer = useQuery({
    queryKey: ['customer', workspace.slug, id],
    queryFn: () => get<CustomerDetail>(`${api}/customers/${id}`),
    enabled: can('customers:read'),
  });
  if (!can('customers:read')) return <NoAccess title="Customer" what="customers" />;
  if (isMissing(customer.error)) return <NotFound />;
  if (customer.isError && !customer.data) {
    return (
      <Failed error={customer.error} retry={() => void customer.refetch()} what="this customer" />
    );
  }
  if (!customer.data) {
    return (
      <Loading label="Loading customer">
        <Skeleton className="h-9 w-52" />
        <Skeleton className="mt-6 h-96" />
      </Loading>
    );
  }
  return <Customer key={id} customer={customer.data} />;
}

function Customer({ customer }: { customer: CustomerDetail }) {
  const { workspace, api, app, can } = useWorkspace();
  const { sales, currency } = customer;
  const timezone = workspace.stores.find((s) => s.slug === customer.store.slug)?.timezone ?? 'UTC';
  const when = (instant: string | null) => (instant ? dateTime(instant, timezone) : '–');
  const figures = [
    ['Net sales', money(sales.netSalesMinor, currency)],
    ['Orders', count(sales.orderCount)],
    [
      'Average order',
      sales.averageOrderMinor === null ? '–' : money(sales.averageOrderMinor, currency),
    ],
    ['Units', count(sales.units)],
    ['First order', when(sales.firstOrderAt)],
    ['Latest order', when(sales.lastOrderAt)],
  ];
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title={customer.name}
        back={{ to: `${app}/customers?store=${customer.store.slug}`, label: 'Customers' }}
        detail={
          <>
            {customer.store.name}. {customer.email ?? 'Your role does not include contact details.'}
          </>
        }
      />
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3.5 border-y border-rule py-3.5 sm:grid-cols-3 lg:grid-cols-6">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[13px] text-muted">{label}</dt>
            <dd className="mt-0.5 text-lg font-semibold whitespace-nowrap tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-4">
          <Panel
            title="Orders"
            aside={
              <span className="text-[13px] text-muted">
                {customer.orderTotal > customer.orders.length
                  ? `Latest ${count(customer.orders.length)} of ${count(customer.orderTotal)}`
                  : 'Including drafts and cancelled'}
              </span>
            }
          >
            {customer.orders.length ? (
              <OrderRows orders={customer.orders} timezone={timezone} ofOne />
            ) : (
              <p className="px-4 pb-4 text-muted sm:px-5">No orders yet.</p>
            )}
          </Panel>
          <Panel title="History">
            {customer.timeline.length ? (
              <Timeline entries={customer.timeline} timezone={timezone} />
            ) : (
              <p className="px-4 pb-4 text-muted sm:px-5">Nothing recorded yet.</p>
            )}
          </Panel>
        </div>
        <div className="grid min-w-0 gap-4 max-lg:md:grid-cols-2 max-lg:md:items-start">
          <TagEditor customer={customer} />
          <Notes
            notes={customer.notes}
            path={`${api}/customers/${customer.id}/notes`}
            timezone={timezone}
            canWrite={can('customers:write')}
          />
        </div>
      </div>
    </div>
  );
}
