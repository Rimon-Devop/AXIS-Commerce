import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { MAX_QUANTITY } from '@axis/commerce-domain';
import type { OrderDetail, Quote, Store, VariantOption } from '@axis/contracts';
import { ApiError, command, get } from '../api';
import { count, money, plural } from '../format';
import { NotFound } from '../pages/not-found';
import { Combobox } from '../ui/combobox';
import { pickStore, useParamsState } from '../ui/filters';
import { fieldError, FormError, SelectField, useCommand } from '../ui/form';
import { isMissing } from '../ui/missing';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { ProductMark } from '../ui/product-mark';
import { Empty, Failed, Loading, Skeleton } from '../ui/states';
import { announce } from '../ui/toast';
import { MoneyLines } from './money-lines';

interface Line {
  id: string;
  title: string;
  sku: string;
  /** Text, so the field can be empty while typing. */
  quantity: string;
}
interface Customer {
  id: string;
  name: string;
}

export function NewOrderPage() {
  const { workspace, can, app } = useWorkspace();
  const { get: param } = useParamsState();
  const native = workspace.stores.filter((store) => store.type === 'native');
  const asked = pickStore(workspace, param('store'));
  const store = asked?.type === 'native' ? asked : native[0];
  if (!can('orders:write')) return <NoAccess title="New order" what="creating orders" />;
  if (!store) {
    return (
      <Empty title="No store takes manual orders">
        Imported stores are read-only. Orders for them are made at the source.
      </Empty>
    );
  }
  return (
    <OrderForm
      store={store}
      title="New order"
      back={{ to: `${app}/orders?store=${store.slug}`, label: 'Orders' }}
    />
  );
}

export function EditOrderPage() {
  const { id = '' } = useParams();
  const { workspace, api, app, can } = useWorkspace();
  const order = useQuery({
    queryKey: ['order', workspace.slug, id],
    queryFn: () => get<OrderDetail>(`${api}/orders/${id}`),
    enabled: can('orders:write'),
  });
  if (!can('orders:write')) return <NoAccess title="Edit draft" what="changing orders" />;
  if (isMissing(order.error)) return <NotFound />;
  if (order.isError && !order.data) {
    return <Failed error={order.error} retry={() => void order.refetch()} what="this order" />;
  }
  if (!order.data) {
    return (
      <Loading label="Loading order">
        <Skeleton className="h-96 w-full" />
      </Loading>
    );
  }
  const store = workspace.stores.find((item) => item.slug === order.data.store.slug);
  const back = { to: `${app}/orders/${id}`, label: order.data.orderNo };
  if (!store || !order.data.actions.includes('edit')) {
    return (
      <div className="space-y-5">
        <PageHeader title="Edit draft" back={back} />
        <Empty title="This order can no longer be edited">
          Only drafts can be changed. Placed orders can be sent or cancelled.
        </Empty>
      </div>
    );
  }
  return (
    <OrderForm
      // A newer version starts the form again from what is saved now.
      key={order.data.version}
      store={store}
      title={`Edit ${order.data.orderNo}`}
      back={back}
      draft={order.data}
    />
  );
}

/** Waits until typing stops before asking the server for a price. */
function useSettled<T>(value: T): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), 250);
    return () => window.clearTimeout(timer);
  }, [value]);
  return settled;
}

const validQuantity = (text: string) => {
  const n = Number(text);
  return /^\d+$/.test(text) && n >= 1 && n <= MAX_QUANTITY ? n : null;
};

function OrderForm({
  store,
  title,
  back,
  draft,
}: {
  store: Store;
  title: string;
  back: { to: string; label: string };
  draft?: OrderDetail;
}) {
  const { api, app } = useWorkspace();
  const navigate = useNavigate();
  const [customer, setCustomer] = useState<Customer | null>(draft?.customer ?? null);
  const [discount, setDiscount] = useState(draft?.discountPercent ?? 0);
  const [lines, setLines] = useState<Line[]>(
    draft?.items.map((item) => ({
      id: item.variantId,
      title: item.title,
      sku: item.sku,
      quantity: String(item.quantity),
    })) ?? [],
  );
  const [problem, setProblem] = useState<'customer' | 'items' | null>(null);
  const customerInput = useRef<HTMLInputElement>(null);
  const productInput = useRef<HTMLInputElement>(null);

  const complete = lines.length > 0 && lines.every((line) => validQuantity(line.quantity));
  const basket = {
    items: lines.map((line) => ({ variantId: line.id, quantity: Number(line.quantity) })),
    discountPercent: discount,
  };
  const settled = useSettled(complete ? JSON.stringify({ store: store.slug, ...basket }) : '');
  const quote = useQuery({
    queryKey: ['quote', api, settled],
    queryFn: () =>
      command<Quote>('POST', `${api}/orders/quote`, JSON.parse(settled), crypto.randomUUID()),
    enabled: !!settled,
    placeholderData: keepPreviousData,
  });
  const priced = complete && settled ? quote.data : undefined;
  const current = settled === (complete ? JSON.stringify({ store: store.slug, ...basket }) : '');

  const finish = (message: string) => (order: OrderDetail) => {
    announce(message);
    void navigate(`${app}/orders/${order.id}`, { replace: !!draft });
  };
  const place = useCommand<OrderDetail>({
    path: `${api}/orders`,
    onSuccess: finish('Order placed'),
  });
  const save = useCommand<OrderDetail>(
    draft
      ? { method: 'PATCH', path: `${api}/orders/${draft.id}`, onSuccess: finish('Draft saved') }
      : { path: `${api}/orders`, onSuccess: finish('Draft saved') },
  );
  const error = place.error ?? save.error;
  const busy = place.isPending || save.isPending;

  const submit = (confirm: boolean) => {
    place.reset();
    save.reset();
    if (!customer) {
      setProblem('customer');
      return customerInput.current?.focus();
    }
    if (!complete) {
      setProblem('items');
      return lines.length ? undefined : productInput.current?.focus();
    }
    setProblem(null);
    const body = { ...basket, customerId: customer.id };
    if (draft) save.mutate({ ...body, version: draft.version });
    else (confirm ? place : save).mutate({ ...body, store: store.slug, confirm });
  };
  const change = (id: string, quantity: string) =>
    setLines(lines.map((line) => (line.id === id ? { ...line, quantity } : line)));

  return (
    <form
      noValidate
      className="space-y-4 sm:space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit(!draft);
      }}
    >
      <PageHeader
        title={title}
        back={back}
        detail={`${store.name}, prices in ${store.currency}.`}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-4">
          <Panel title="Customer">
            <div className="px-4 pb-5 sm:px-5">
              <Combobox<Customer>
                label="Who is it for?"
                placeholder="Search customers by name"
                path={`${api}/customer-options`}
                params={{ store: store.slug }}
                selected={customer?.name ?? ''}
                render={(item) => item.name}
                ref={customerInput}
                error={problem === 'customer' && !customer ? 'Choose a customer.' : undefined}
                onPick={setCustomer}
              />
            </div>
          </Panel>
          <Panel title="Items">
            <div className="px-4 pb-4 sm:px-5">
              <Combobox<VariantOption>
                label="Add a product"
                placeholder="Search by name or SKU"
                path={`${api}/variants`}
                params={{ store: store.slug }}
                ref={productInput}
                error={
                  problem === 'items' && !lines.length ? 'Add at least one product.' : undefined
                }
                render={(item) => (
                  <span className="flex w-full items-center gap-3">
                    <ProductMark category={item.category} image={item.image} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{item.title}</span>
                      <span className="text-[12.5px] text-muted">{item.sku}</span>
                    </span>
                    <span className="text-right tabular-nums">
                      {money(item.priceMinor, item.currency)}
                      <span className="block text-[12.5px] text-muted">
                        {item.available > 0 ? `${count(item.available)} available` : 'Out of stock'}
                      </span>
                    </span>
                  </span>
                )}
                onPick={(item) => {
                  const existing = lines.find((line) => line.id === item.id);
                  if (existing) {
                    change(item.id, String((validQuantity(existing.quantity) ?? 0) + 1));
                  } else {
                    setLines([
                      ...lines,
                      { id: item.id, title: item.title, sku: item.sku, quantity: '1' },
                    ]);
                  }
                }}
              />
            </div>
            {lines.length > 0 && (
              <ul className="border-t border-line">
                {lines.map((line, index) => {
                  const offer = priced?.items.find((item) => item.variantId === line.id);
                  const quantity = validQuantity(line.quantity);
                  const short = offer && quantity && offer.available < quantity;
                  const refused = fieldError(error, `items.${index}`);
                  return (
                    <li
                      key={line.id}
                      className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3 last:border-0 sm:grid-cols-[1fr_88px_100px_40px] sm:px-5"
                    >
                      <p className="min-w-0">
                        <span className="block font-medium">{line.title}</span>
                        <span className="text-[12.5px] text-muted">
                          {line.sku}
                          {offer && `, ${money(offer.unitPriceMinor, store.currency)} each`}
                        </span>
                      </p>
                      <input
                        aria-label={`Quantity of ${line.title}`}
                        aria-invalid={!quantity || !!short || undefined}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={MAX_QUANTITY}
                        className="field text-right tabular-nums max-sm:order-1 max-sm:w-24"
                        value={line.quantity}
                        onChange={(event) => change(line.id, event.target.value)}
                      />
                      <p className="text-right font-medium tabular-nums max-sm:col-start-2 max-sm:row-start-1">
                        {offer ? money(offer.lineMinor, store.currency) : '–'}
                      </p>
                      <button
                        type="button"
                        aria-label={`Remove ${line.title}`}
                        className="grid size-10 place-items-center rounded-control text-muted hover:bg-canvas hover:text-negative max-sm:order-2 max-sm:size-11 max-sm:justify-self-end"
                        onClick={() => {
                          setLines(lines.filter((other) => other.id !== line.id));
                          productInput.current?.focus();
                        }}
                      >
                        <Trash2 size={17} aria-hidden />
                      </button>
                      {(!quantity || short || refused) && (
                        <p
                          role="status"
                          className={`order-3 col-span-full text-[13px] ${short || refused ? 'text-caution' : 'text-negative'}`}
                        >
                          {!quantity
                            ? 'Enter a whole number of at least 1.'
                            : (refused ??
                              (offer?.available
                                ? `Only ${plural(offer.available, 'unit')} can be sent from one location. You can still save a draft.`
                                : 'Out of stock. You can still save a draft.'))}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
        <Panel title="Total" className="lg:sticky lg:top-20">
          <div className="space-y-4 px-4 pb-5 sm:px-5">
            <SelectField
              label="Discount"
              value={discount}
              onChange={(event) => setDiscount(Number(event.target.value))}
            >
              {[0, 5, 10, 15, 20, 25, 30, 40, 50].map((percent) => (
                <option key={percent} value={percent}>
                  {percent ? `${percent}%` : 'None'}
                </option>
              ))}
            </SelectField>
            {quote.isError && complete ? (
              <FormError error={quote.error} />
            ) : priced ? (
              <div aria-busy={quote.isPlaceholderData || !current}>
                <div className={`eases ${quote.isPlaceholderData || !current ? 'opacity-50' : ''}`}>
                  <MoneyLines totals={priced} />
                </div>
              </div>
            ) : (
              <p className="text-muted">Prices appear when you add a product.</p>
            )}
            {!(error instanceof ApiError && error.code === 'INSUFFICIENT_STOCK') && (
              <FormError error={error} />
            )}
            <div className="grid gap-2">
              {!draft && (
                <button
                  type="submit"
                  className="control control-primary"
                  disabled={busy || (priced && current && !priced.canConfirm)}
                >
                  {place.isPending ? 'Placing…' : 'Place order'}
                </button>
              )}
              <button
                type={draft ? 'submit' : 'button'}
                className={`control ${draft ? 'control-primary' : ''}`}
                disabled={busy}
                onClick={draft ? undefined : () => submit(false)}
              >
                {save.isPending ? 'Saving…' : 'Save draft'}
              </button>
            </div>
            <p className="text-[13px] text-muted">
              {draft
                ? 'Saving uses today’s prices. Place the order from its page.'
                : 'Placing an order reserves the stock. A draft reserves nothing.'}
            </p>
          </div>
        </Panel>
      </div>
    </form>
  );
}
