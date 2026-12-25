import mongoose, { type ClientSession } from 'mongoose';
import { z } from 'zod';
import {
  addDays,
  CsvError,
  dayInZone,
  FORMULA,
  formatMinor,
  isDayKey,
  MAX_IMPORT_AGE_DAYS,
  MAX_IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  MAX_ORDER_LINES,
  parseCsv,
  parseMinor,
  priceOrder,
  readPaid,
  readQuantity,
  startOfDay,
  suggestMapping,
  type Currency,
  type ImportField,
  type ImportMapping,
} from '@axis/commerce-domain';
import type { Import, Imports, MappingInput } from '@axis/contracts';
import { audit, runOnce, stale, transact } from '../db/command';
import type { ImportDoc, StoreDoc } from '../db/models';
import type { WorkspaceScope } from '../db/scope';
import { HttpError, notFound } from '../http/errors';
import type { Handler } from '../worker/engine';
import { enqueue } from './jobs';
import { insertOrder, insertPayment, stockPlaces } from './order-commands';
import { requireNative, requireStore } from './shared';

const { trusted } = mongoose;
const LISTED = 20;
const SAMPLE = 5;
const MAX_PROBLEMS = 100;
const MAX_CELL = 500;
const HOUR = 3_600_000;
/** An upload nobody confirms is deleted after this. */
const KEPT = 24 * HOUR;

interface Row {
  line: number;
  cells: string[];
}
interface Problem {
  line: number;
  order: string;
  message: string;
}
/** One order as it will be saved. Prices are not here, because the catalogue has them. */
interface PlannedOrder {
  ref: string;
  line: number;
  email: string;
  name: string;
  orderedAt: Date;
  paid: boolean;
  items: { variantId: string; quantity: number }[];
}

const badFile = (message: string) => new HttpError(400, 'INVALID_FILE', message);

/** Reads the bytes strictly. Anything that is not plain CSV text is refused. */
function readFile(body: unknown): { headers: string[]; rows: Row[] } {
  if (!Buffer.isBuffer(body) || !body.length) throw badFile('Send a CSV file with content.');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    throw badFile('The file is not UTF-8 text. Save it as "CSV UTF-8" and try again.');
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text)) {
    throw badFile('The file has characters that do not belong in a CSV file.');
  }
  let parsed: ReturnType<typeof parseCsv>;
  try {
    parsed = parseCsv(text);
  } catch (error) {
    if (error instanceof CsvError) throw badFile(`Line ${error.line}: ${error.message}`);
    throw error;
  }
  const [first, ...rows] = parsed;
  const headers = first?.cells.map((cell) => cell.trim().slice(0, 60)) ?? [];
  if (headers.length < 2) throw badFile('The first line must name the columns.');
  if (headers.length > MAX_IMPORT_COLUMNS) {
    throw badFile(`The file has more than ${MAX_IMPORT_COLUMNS} columns.`);
  }
  if (!rows.length) throw badFile('The file has no rows below its first line.');
  if (rows.length > MAX_IMPORT_ROWS) {
    throw badFile(`The file has ${rows.length} rows. ${MAX_IMPORT_ROWS} is the most.`);
  }
  const long = rows.find((row) => row.cells.some((cell) => cell.length > MAX_CELL));
  if (long) throw badFile(`Line ${long.line}: a cell is longer than ${MAX_CELL} characters.`);
  return { headers, rows };
}

export async function uploadImport(
  scope: WorkspaceScope,
  key: string,
  input: { store: string; name: string },
  body: unknown,
): Promise<string> {
  const store = await requireStore(scope, input.store);
  const { headers, rows } = readFile(body);
  requireNative(store);
  return runOnce(scope, key, 'import.upload', { ...input, headers, rows }, async (tx) => {
    // A file with the same columns was mapped before, so the answer is known.
    const earlier = await scope.find(
      'ImportRun',
      { storeId: store._id, headers, state: trusted({ $ne: 'uploaded' }) },
      { sort: { at: -1, _id: -1 }, limit: 1, tx },
    );
    const [id] = await scope.insert(
      'ImportRun',
      [
        {
          storeId: store._id,
          // The name is only shown, never used as a path.
          file: input.name.replace(/[\p{Cc}\p{Cf}/\\]/gu, '_'),
          startedBy: scope.actor.name,
          at: scope.eventTime(),
          headers,
          rowCount: rows.length,
          rows,
          mapping: earlier[0]?.mapping ?? suggestMapping(headers),
          expiresAt: new Date(Date.now() + KEPT),
        },
      ],
      tx,
    );
    return String(id);
  });
}

/** Demo data must stay invented, so only addresses that can never exist are taken. */
const RESERVED = /(?:\.|@)(?:test|example|invalid)$|@example\.(?:com|net|org)$/;

function readDay(text: string): string | null {
  const day = /^(\d{4}-\d{2}-\d{2})(?:[T ]\d{2}:\d{2}.*)?$/.exec(text)?.[1];
  return day && isDayKey(day) ? day : null;
}

/** Checks every row against the store. It reads and calculates, and saves nothing. */
async function plan(
  scope: WorkspaceScope,
  store: StoreDoc,
  rows: Row[],
  columns: number,
  mapping: ImportMapping,
  tx?: ClientSession,
) {
  const options = tx ? { tx } : {};
  const problems: Problem[] = [];
  const cell = (row: Row, field: ImportField) => {
    const index = mapping[field];
    return index === undefined ? '' : (row.cells[index] ?? '').trim();
  };
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const order = cell(row, 'order');
    const refuse = (message: string) => problems.push({ line: row.line, order, message });
    if (row.cells.length !== columns) {
      refuse(`This line has ${row.cells.length} cells instead of ${columns}.`);
    } else if (!order || order.length > 60) {
      refuse(order ? 'The order number is too long.' : 'The order number is missing.');
    } else groups.set(order, [...(groups.get(order) ?? []), row]);
  }
  const refs = [...groups.keys()];
  const skus = [...new Set(rows.map((row) => cell(row, 'sku')))];
  const channel = await scope.findOne('Channel', { storeId: store._id, type: 'csv' }, tx);
  if (!channel) throw new HttpError(409, 'NOT_CONFIGURED', 'This store takes no imported orders.');
  const [existing, variants] = [
    await scope.find(
      'Order',
      { storeId: store._id, channelId: channel._id, externalId: trusted({ $in: refs }) },
      options,
    ),
    await scope.find('Variant', { storeId: store._id, sku: trusted({ $in: skus }) }, options),
  ];
  const products = await scope.find(
    'Product',
    { _id: trusted({ $in: variants.map((variant) => variant.productId) }) },
    options,
  );
  const known = new Set(existing.map((order) => order.externalId));
  const places = await stockPlaces(scope, variants, tx);
  /** What earlier orders of this file would already have taken. */
  const taken = new Map<string, number>();
  const today = dayInZone(scope.now(), store.timezone);
  const currency = store.currency as Currency;
  const orders: PlannedOrder[] = [];
  let knownCount = 0;
  let totalMinor = 0;

  for (const [ref, lines] of groups) {
    if (known.has(ref)) {
      knownCount += 1;
      continue;
    }
    const before = problems.length;
    const refuse = (line: number, message: string) => problems.push({ line, order: ref, message });
    const first = lines[0] as Row;
    if (FORMULA.test(ref)) refuse(first.line, 'The order number starts like a formula.');
    for (const field of ['email', 'name', 'date', 'paid'] as const) {
      const other = lines.find(
        (row) => cell(row, field) && cell(row, field) !== cell(first, field),
      );
      if (other) refuse(other.line, `The ${field} differs from line ${first.line} of this order.`);
    }
    const email = cell(first, 'email').toLowerCase();
    if (email.length > 254 || !z.email().safeParse(email).success) {
      refuse(first.line, 'The email address is not valid.');
    } else if (scope.workspace.demo && !RESERVED.test(email)) {
      refuse(first.line, 'The demo only takes invented addresses that end in .test or .example.');
    }
    const name = cell(first, 'name') || 'Imported customer';
    if (name.length > 80 || FORMULA.test(name)) refuse(first.line, 'The name is not valid.');
    const paid = readPaid(cell(first, 'paid'));
    if (paid === null) refuse(first.line, 'Paid must be yes or no.');
    const date = cell(first, 'date');
    const day = date ? readDay(date) : today;
    if (!day) refuse(first.line, 'Write the date as 2026-11-30.');
    else if (day > today) refuse(first.line, 'The date is in the future.');
    else if (day < addDays(today, -MAX_IMPORT_AGE_DAYS)) {
      refuse(first.line, `The date is more than ${MAX_IMPORT_AGE_DAYS} days ago.`);
    }
    if (lines.length > MAX_ORDER_LINES) {
      refuse(first.line, `An order can have ${MAX_ORDER_LINES} lines.`);
    }
    const items: PlannedOrder['items'] = [];
    const priced: { unitPriceMinor: number; quantity: number }[] = [];
    const holds: [string, number][] = [];
    for (const row of lines) {
      const variant = variants.find((item) => item.sku === cell(row, 'sku'));
      const product = variant && products.find((item) => item._id.equals(variant.productId));
      const quantity = readQuantity(cell(row, 'quantity'));
      if (!variant || variant.status !== 'active' || product?.status !== 'active') {
        refuse(row.line, 'This store sells no product with this SKU.');
        continue;
      }
      if (quantity === null) {
        refuse(row.line, 'The quantity must be a whole number above 0.');
        continue;
      }
      if (items.some((item) => item.variantId === String(variant._id))) {
        refuse(row.line, 'The same SKU is already in this order.');
        continue;
      }
      const price = cell(row, 'price');
      if (price && parseMinor(price, currency) !== variant.priceMinor) {
        const right = formatMinor(variant.priceMinor, currency);
        refuse(row.line, `The price differs from the catalogue, which says ${right}.`);
        continue;
      }
      const place = places(variant).find(
        (item) => item.onHand - item.reserved - (taken.get(String(item._id)) ?? 0) >= quantity,
      );
      if (!place) {
        refuse(row.line, 'There is not enough stock in one location.');
        continue;
      }
      holds.push([String(place._id), quantity]);
      items.push({ variantId: String(variant._id), quantity });
      priced.push({ unitPriceMinor: variant.priceMinor, quantity });
    }
    if (problems.length > before || !day) continue;
    for (const [id, quantity] of holds) taken.set(id, (taken.get(id) ?? 0) + quantity);
    const noon = new Date(startOfDay(day, store.timezone).getTime() + 12 * HOUR);
    totalMinor += priceOrder({
      lines: priced,
      discountPercent: 0,
      shippingMinor: store.shippingMinor,
      taxBasisPoints: store.taxBasisPoints,
    }).totalMinor;
    orders.push({
      ...{ ref, line: first.line, email, name, items, paid: paid ?? false },
      // The file has no time of day. Today's orders are placed now.
      orderedAt: noon < scope.now() ? noon : scope.now(),
    });
  }
  const refused = new Set(problems.map((problem) => problem.order || `line ${problem.line}`)).size;
  const check = { ready: orders.length, known: knownCount, refused, currency, totalMinor };
  return { orders, problems: problems.sort((a, b) => a.line - b.line), check };
}

async function requireImport(scope: WorkspaceScope, id: string, tx?: ClientSession) {
  const found = await scope.findOne('ImportRun', { _id: id }, tx);
  const store = found && (await scope.findOne('Store', { _id: found.storeId }, tx));
  if (!store)
    throw notFound('Import not found. Files that were not confirmed are deleted after a day.');
  return { found, store };
}

/** The dry run. It keeps the chosen columns and what was found, and touches no order. */
export async function checkImport(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: MappingInput,
): Promise<string> {
  await requireImport(scope, id);
  return runOnce(scope, key, `import.check:${id}`, input, async (tx) => {
    const { found, store } = await requireImport(scope, id, tx);
    if (found.state !== 'uploaded' && found.state !== 'checked') throw alreadyDone();
    if (Object.values(input.mapping).some((index) => index >= found.headers.length)) {
      const message = 'The file has no such column.';
      throw new HttpError(400, 'INVALID_REQUEST', message, [{ path: 'mapping', message }]);
    }
    const { problems, check } = await plan(
      scope,
      store,
      found.rows,
      found.headers.length,
      input.mapping,
      tx,
    );
    const saved = await scope.update(
      'ImportRun',
      { _id: found._id, version: input.version },
      {
        $set: {
          state: 'checked',
          mapping: input.mapping,
          check,
          problems: problems.slice(0, MAX_PROBLEMS),
          problemCount: problems.length,
        },
        $inc: { version: 1 },
      },
      tx,
    );
    if (!saved) throw stale();
    return id;
  });
}
const alreadyDone = () =>
  new HttpError(409, 'INVALID_TRANSITION', 'This file has already been imported.');

/** Fixes what will be saved and hands it to the worker. The uploaded rows go now. */
export async function commitImport(
  scope: WorkspaceScope,
  key: string,
  id: string,
  input: { version: number },
): Promise<string> {
  await requireImport(scope, id);
  return runOnce(scope, key, `import.commit:${id}`, input, async (tx) => {
    const { found, store } = await requireImport(scope, id, tx);
    if (found.version !== input.version) throw stale();
    if (found.state !== 'checked') {
      if (found.state === 'uploaded') {
        throw new HttpError(409, 'INVALID_TRANSITION', 'Check the file before importing it.');
      }
      throw alreadyDone();
    }
    const { orders, check } = await plan(
      scope,
      store,
      found.rows,
      found.headers.length,
      found.mapping as ImportMapping,
      tx,
    );
    const before = found.check as Import['check'];
    if (check.ready !== before?.ready || check.totalMinor !== before.totalMinor) {
      throw new HttpError(
        409,
        'CHANGED_ELSEWHERE',
        'Stock, prices or orders have changed since the check. Check the file again.',
      );
    }
    if (!orders.length) {
      throw new HttpError(409, 'NOTHING_TO_DO', 'No order in this file can be imported.');
    }
    const jobId = await enqueue(scope, tx, {
      type: 'import',
      key: `import:${id}`,
      title: `Import of ${found.file}`,
      subjectId: found._id,
    });
    await scope.update(
      'ImportRun',
      { _id: found._id },
      {
        $set: { state: 'running', orders, rows: [], skipped: check.known, jobId, expiresAt: null },
        $inc: { version: 1 },
      },
      tx,
    );
    await audit(scope, tx, {
      action: 'import.confirmed',
      resourceType: 'import',
      resourceId: found._id,
      summary: `Import of ${orders.length} ${orders.length === 1 ? 'order' : 'orders'} confirmed`,
    });
    return id;
  });
}

async function saveOrder(
  scope: WorkspaceScope,
  tx: ClientSession,
  store: StoreDoc,
  order: PlannedOrder,
): Promise<'created' | 'skipped'> {
  const channel = await scope.findOne('Channel', { storeId: store._id, type: 'csv' }, tx);
  const same = { storeId: store._id, channelId: channel?._id, externalId: order.ref };
  if (await scope.findOne('Order', same, tx)) return 'skipped';
  const at = { storeId: store._id, emailNormalized: order.email };
  let customer = await scope.findOne('Customer', at, tx);
  if (!customer) {
    await scope.insert('Customer', [{ ...at, displayName: order.name }], tx);
    customer = await scope.findOne('Customer', at, tx);
  }
  if (!customer) throw notFound('Customer not found.');
  const saved = await insertOrder(scope, tx, {
    store,
    channel: 'csv',
    customer: { customerId: customer._id, customerName: customer.displayName },
    basket: { items: order.items, discountPercent: 0 },
    confirm: true,
    imported: { externalId: order.ref, orderedAt: order.orderedAt },
  });
  if (order.paid) await insertPayment(scope, tx, saved);
  return 'created';
}

/** Saves one order after another, each with its place in the list, so a restart repeats none. */
export const importHandler: Handler = {
  async run({ scope, job, keep }) {
    const load = async (tx?: ClientSession) => requireImport(scope, String(job.subjectId), tx);
    const { found, store } = await load();
    const orders = found.orders as PlannedOrder[];
    for (let index = found.next; index < orders.length; index += 1) {
      const order = orders[index] as PlannedOrder;
      const step =
        (field: 'created' | 'skipped' | 'failed', problem?: Problem) =>
        async (tx: ClientSession) => {
          const { found: now } = await load(tx);
          await scope.update(
            'ImportRun',
            { _id: now._id },
            {
              $set: {
                next: index + 1,
                ...(problem && now.problems.length < MAX_PROBLEMS
                  ? { problems: [...now.problems, problem] }
                  : {}),
              },
              $inc: { [field]: 1, ...(problem ? { problemCount: 1 } : {}) },
            },
            tx,
          );
        };
      try {
        await transact(async (tx) => {
          await keep(tx);
          await step(await saveOrder(scope, tx, store, order))(tx);
        });
      } catch (error) {
        // Stock can be gone since the check. The other orders still go through.
        const lasting = ['INSUFFICIENT_STOCK', 'ARCHIVED', 'NOT_FOUND', 'NOT_CONFIGURED'];
        if (!(error instanceof HttpError) || !lasting.includes(error.code)) throw error;
        const { message } = error;
        await transact(async (tx) => {
          await keep(tx);
          await step('failed', { line: order.line, order: order.ref, message })(tx);
        });
      }
    }
    return async (tx) => {
      const { found: now } = await load(tx);
      await scope.update(
        'ImportRun',
        { _id: now._id },
        { $set: { state: 'done', orders: [] }, $inc: { version: 1 } },
        tx,
      );
      const { created, skipped, failed } = now;
      const result = `${created} new, ${skipped} already there${failed ? `, ${failed} refused` : ''}`;
      await audit(scope, tx, {
        action: 'import.done',
        resourceType: 'import',
        resourceId: now._id,
        summary: `Import finished: ${result}`,
      });
      return result;
    };
  },
  async failed({ scope, job }, tx, { stopped }) {
    if (!stopped) return;
    await scope.update('ImportRun', { _id: job.subjectId }, { $set: { state: 'failed' } }, tx);
  },
};

const row = (found: ImportDoc): Imports['items'][number] => ({
  id: String(found._id),
  version: found.version,
  file: found.file,
  state: found.state,
  rows: found.rowCount,
  startedBy: found.startedBy,
  at: found.at.toISOString(),
  created: found.created,
  skipped: found.skipped,
  failed: found.failed,
});

export async function listImports(
  scope: WorkspaceScope,
  query: { store: string },
): Promise<Imports> {
  const store = await requireStore(scope, query.store);
  const items = await scope.find(
    'ImportRun',
    { storeId: store._id },
    { sort: { at: -1, _id: -1 }, limit: LISTED },
  );
  return { items: items.map(row) };
}

export async function getImport(scope: WorkspaceScope, id: string): Promise<Import> {
  const { found, store } = await requireImport(scope, id);
  return {
    ...row(found),
    store: { slug: store.slug, name: store.name },
    jobId: found.jobId ? String(found.jobId) : null,
    headers: found.headers,
    sample: found.rows.slice(0, SAMPLE).map((item) => item.cells),
    mapping: found.mapping as ImportMapping,
    check: found.check as Import['check'],
    problems: found.problems,
    problemCount: found.problemCount,
  };
}
