import {
  csvFile,
  csvMoney,
  csvText,
  previousPeriod,
  type Currency,
  MAX_EXPORT_ROWS,
} from '@axis/commerce-domain';
import {
  type ExportInput,
  type Exports,
  type Report,
  type ReportQuery,
  type ReportType,
} from '@axis/contracts';
import { audit, runOnce } from '../db/command';
import type { WorkspaceScope } from '../db/scope';
import { forbidden, HttpError } from '../http/errors';
import type { OrderWithChannel } from './orders';
import {
  changeAgainst,
  compare,
  salesByChannel,
  salesByProduct,
  salesFilter,
  salesPoints,
  select,
  totals,
  type Figures,
  type Selection,
} from './sales';

type Cell = string | number | null;
type Column = Report['columns'][number];
interface Page {
  skip: number;
  limit: number;
}

const text = (label: string): Column => ({ label, kind: 'text' });
const count = (label: string): Column => ({ label, kind: 'count' });
const money = (label: string): Column => ({ label, kind: 'money' });
const percent = (label: string): Column => ({ label: `${label} (%)`, kind: 'percent' });

const GOODS = [money('Gross sales'), money('Discounts'), money('Returns'), money('Net sales')];
const VERSUS = [money('Previous net sales'), percent('Change')];
const goods = (row: Figures): Cell[] => [
  row.grossMinor,
  row.discountMinor,
  row.returnedMinor,
  row.netMinor,
];

const NAMES: Record<ReportType, string> = {
  days: 'Sales by day',
  channels: 'Sales by channel',
  products: 'Sales by product',
  orders: 'Orders',
  stores: 'Stores',
};
const STATES: Record<string, string> = {
  confirmed: 'Confirmed',
  completed: 'Completed',
  unpaid: 'Unpaid',
  simulatedPaid: 'Paid (simulated)',
  simulatedFailed: 'Failed (simulated)',
  voided: 'Voided',
  simulatedPartRefund: 'Part refunded (simulated)',
  simulatedRefunded: 'Refunded (simulated)',
  unfulfilled: 'Unfulfilled',
  partiallyFulfilled: 'Part fulfilled',
  fulfilled: 'Fulfilled',
};

/** 2026-11-30 17:00, on the store's own clock. */
function localTime(at: Date, timeZone: string): string {
  // Swedish writes dates the ISO way.
  return at.toLocaleString('sv-SE', { timeZone }).slice(0, 16);
}

type Built = Omit<Report, 'previousPeriod'>;

async function byDay(scope: WorkspaceScope, selection: Selection, page: Page): Promise<Built> {
  const currency = selection.store.currency as Currency;
  const [points, all, comparison] = await Promise.all([
    salesPoints(scope, selection),
    totals(scope, selection),
    compare(scope, selection),
  ]);
  const cells = (label: string, row: Figures): Cell[] => [
    label,
    row.orderCount,
    row.units,
    ...goods(row),
    row.averageOrderMinor,
    currency,
  ];
  return {
    columns: [
      text('Day'),
      count('Orders'),
      count('Units'),
      ...GOODS,
      money('Average order'),
      text('Currency'),
    ],
    rows: points
      .slice(page.skip, page.skip + page.limit)
      .map((point) => ({ ref: point.from, currency, cells: cells(point.from, point) })),
    totals: { currency, cells: cells('Total', all) },
    total: points.length,
    comparison,
  };
}

async function byChannel(scope: WorkspaceScope, selection: Selection, page: Page): Promise<Built> {
  const [{ channels, currency, comparison }, all] = await Promise.all([
    salesByChannel(scope, selection),
    totals(scope, selection),
  ]);
  return {
    columns: [
      text('Channel'),
      count('Orders'),
      count('Units'),
      ...GOODS,
      money('Average order'),
      percent('Share of net sales'),
      ...VERSUS,
      text('Currency'),
    ],
    rows: channels.slice(page.skip, page.skip + page.limit).map((row) => ({
      ref: row.id,
      currency,
      cells: [
        row.name,
        row.orderCount,
        row.units,
        ...goods(row),
        row.averageOrderMinor,
        row.share,
        row.previousNetMinor,
        row.change,
        currency,
      ],
    })),
    totals: {
      currency,
      cells: [
        'Total',
        all.orderCount,
        all.units,
        ...goods(all),
        all.averageOrderMinor,
        all.netMinor > 0 ? 1 : null,
        null,
        null,
        currency,
      ],
    },
    total: channels.length,
    comparison,
  };
}

async function byProduct(scope: WorkspaceScope, selection: Selection, page: Page): Promise<Built> {
  const [{ items, total, currency, comparison }, all] = await Promise.all([
    salesByProduct(scope, selection, { sort: 'net', ...page }),
    totals(scope, selection),
  ]);
  return {
    columns: [
      text('Product'),
      text('SKU'),
      text('Category'),
      count('Orders'),
      count('Units'),
      ...GOODS,
      percent('Share of net sales'),
      ...VERSUS,
      text('Currency'),
    ],
    rows: items.map((row) => ({
      ref: row.productId,
      currency,
      cells: [
        row.title,
        row.sku,
        row.category,
        row.orderCount,
        row.units,
        ...goods(row),
        row.share,
        row.previousNetMinor,
        row.change,
        currency,
      ],
    })),
    totals: {
      currency,
      // One order can hold several products, so this column does not add up.
      cells: [
        'Total',
        null,
        null,
        null,
        all.units,
        ...goods(all),
        all.netMinor > 0 ? 1 : null,
        null,
        null,
        currency,
      ],
    },
    total,
    comparison,
  };
}

async function byOrder(scope: WorkspaceScope, selection: Selection, page: Page): Promise<Built> {
  const { store } = selection;
  const currency = store.currency as Currency;
  const newest = { $sort: { orderedAt: -1, _id: -1 } } as const;
  const [orders, all] = await Promise.all([
    scope.aggregate<OrderWithChannel>('Order', salesFilter(selection), [
      newest,
      { $skip: page.skip },
      { $limit: page.limit },
      ...scope.join('Channel', 'channelId', 'channel'),
      // A join does not promise to keep the order.
      newest,
    ]),
    totals(scope, selection),
  ]);
  return {
    columns: [
      text('Order'),
      text(`Placed (${store.timezone})`),
      text('Channel'),
      text('Status'),
      text('Payment'),
      text('Fulfillment'),
      count('Units'),
      ...GOODS,
      money('Shipping'),
      money('Tax'),
      money('Total'),
      text('Currency'),
    ],
    rows: orders.map((order) => ({
      ref: String(order._id),
      currency,
      cells: [
        order.orderNo,
        localTime(order.orderedAt, store.timezone),
        order.channel.name,
        STATES[order.status] ?? order.status,
        STATES[order.paymentStatus] ?? order.paymentStatus,
        STATES[order.fulfillmentStatus] ?? order.fulfillmentStatus,
        order.units,
        order.merchandiseMinor,
        order.discountMinor,
        order.returnedMinor ?? 0,
        order.merchandiseMinor - order.discountMinor - (order.returnedMinor ?? 0),
        order.shippingMinor,
        order.taxMinor,
        order.totalMinor,
        currency,
      ],
    })),
    totals: {
      currency,
      cells: [
        'Total',
        null,
        null,
        null,
        null,
        null,
        all.units,
        ...goods(all),
        all.shippingMinor,
        all.taxMinor,
        all.totalMinor,
        currency,
      ],
    },
    total: all.orderCount,
    comparison: null,
  };
}

/** Each store in its own currency and on its own days. There is no total on purpose. */
async function byStore(
  scope: WorkspaceScope,
  query: Pick<ExportInput, 'from' | 'to' | 'currency'>,
  page: Page,
): Promise<Built> {
  const { from, to } = query;
  const stores = (await scope.stores()).filter(
    (store) => !query.currency || store.currency === query.currency,
  );
  const rows = await Promise.all(
    stores.slice(page.skip, page.skip + page.limit).map(async (store) => {
      const now = { store, from, to };
      const [current, previous, comparison] = await Promise.all([
        totals(scope, now),
        totals(scope, { store, ...previousPeriod(from, to) }),
        compare(scope, now),
      ]);
      const before = comparison.coverage === 'complete' ? previous.netMinor : null;
      return {
        ref: store.slug,
        currency: store.currency as Currency,
        cells: [
          store.name,
          store.timezone,
          current.orderCount,
          current.units,
          ...goods(current),
          current.averageOrderMinor,
          before,
          changeAgainst(comparison)(current.netMinor, before),
          store.currency,
        ],
      };
    }),
  );
  return {
    columns: [
      text('Store'),
      text('Time zone'),
      count('Orders'),
      count('Units'),
      ...GOODS,
      money('Average order'),
      ...VERSUS,
      text('Currency'),
    ],
    rows,
    totals: null,
    total: stores.length,
    comparison: null,
  };
}

const BUILDERS = { days: byDay, channels: byChannel, products: byProduct, orders: byOrder };

/** The table on screen and the file are both made here, so they cannot differ. */
async function build(scope: WorkspaceScope, query: ExportInput, page: Page) {
  // Single orders need the permission that guards the order list.
  if (query.type === 'orders' && !scope.permissions.has('orders:read')) throw forbidden();
  if (query.type === 'stores') {
    return { built: await byStore(scope, query, page), selection: null };
  }
  const selection = await select(scope, { ...query, store: query.store ?? '' });
  return { built: await BUILDERS[query.type](scope, selection, page), selection };
}

export async function getReport(scope: WorkspaceScope, query: ReportQuery): Promise<Report> {
  const page = { skip: (query.page - 1) * query.limit, limit: query.limit };
  const { built } = await build(scope, query, page);
  return { ...built, previousPeriod: previousPeriod(query.from, query.to) };
}

function csvCell(value: Cell, { kind }: Column, currency: Currency): string {
  if (value === null) return '';
  if (typeof value === 'string') return csvText(value);
  if (kind === 'money') return csvMoney(value, currency);
  return kind === 'percent' ? (value * 100).toFixed(2) : String(value);
}

/** Every row of a report as a file. Who took which figures is recorded. */
export async function exportReport(scope: WorkspaceScope, key: string, input: ExportInput) {
  const { built, selection } = await build(scope, input, { skip: 0, limit: MAX_EXPORT_ROWS });
  if (built.total > MAX_EXPORT_ROWS) {
    throw new HttpError(
      422,
      'EXPORT_TOO_LARGE',
      `This report has ${built.total.toLocaleString('en-US')} rows. A file holds ${MAX_EXPORT_ROWS.toLocaleString('en-US')}. Choose fewer days.`,
    );
  }
  const channel =
    selection?.channelId && (await scope.findOne('Channel', { _id: selection.channelId }));
  const covers = [
    NAMES[input.type],
    selection?.store.name ?? input.currency ?? 'All stores',
    ...(channel ? [channel.name] : []),
    `${input.from} to ${input.to}`,
    `${built.total} ${built.total === 1 ? 'row' : 'rows'}`,
  ].join(', ');
  await runOnce(scope, key, 'report.export', input, async (tx) => {
    const resourceId = selection?.store._id ?? scope.workspaceId;
    await audit(scope, tx, {
      action: 'report.exported',
      resourceType: 'report',
      resourceId,
      summary: covers,
    });
    return resourceId;
  });
  const { columns, rows } = built;
  const subject = selection?.store.slug ?? `${scope.workspace.slug}-${input.currency ?? 'all'}`;
  return {
    name: `axis-${subject.toLowerCase()}-${input.type}-${input.from}-to-${input.to}.csv`,
    body: csvFile([
      columns.map((column) => csvText(column.label)),
      ...rows.map((row) =>
        row.cells.map((cell, i) => csvCell(cell, columns[i] as Column, row.currency)),
      ),
    ]),
  };
}

/** The latest files taken from this workspace. */
export async function listExports(scope: WorkspaceScope): Promise<Exports> {
  const entries = await scope.find(
    'AuditLog',
    { resourceType: 'report' },
    { sort: { at: -1, _id: -1 }, limit: 10 },
  );
  return {
    items: entries.map((entry) => ({
      id: String(entry._id),
      summary: entry.summary,
      by: entry.actorName,
      at: entry.at.toISOString(),
    })),
  };
}
