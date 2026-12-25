/** What a column of an order file can mean. */
export const IMPORT_FIELDS = [
  'order',
  'email',
  'sku',
  'quantity',
  'name',
  'date',
  'price',
  'paid',
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
export const REQUIRED_IMPORT_FIELDS = ['order', 'email', 'sku', 'quantity'] as const;
/** Which column holds a field, counted from 0. */
export type ImportMapping = Partial<Record<ImportField, number>>;

export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_BYTES = 256 * 1024;
export const MAX_IMPORT_COLUMNS = 40;
/** How far back an imported order may lie. */
export const MAX_IMPORT_AGE_DAYS = 90;

const NAMES: Record<ImportField, string[]> = {
  order: ['order', 'orderno', 'ordernumber', 'orderid', 'orderreference', 'reference'],
  email: ['email', 'customeremail', 'emailaddress', 'billingemail'],
  sku: ['sku', 'itemsku', 'productsku', 'lineitemsku'],
  quantity: ['quantity', 'qty', 'units', 'lineitemquantity'],
  name: ['name', 'customer', 'customername', 'billingname'],
  date: ['date', 'orderdate', 'placedat', 'createdat', 'placed'],
  price: ['price', 'unitprice', 'itemprice', 'lineitemprice'],
  paid: ['paid', 'ispaid', 'financialstatus', 'paymentstatus'],
};

/** Guesses the columns from their titles. The person confirms or changes the guess. */
export function suggestMapping(headers: readonly string[]): ImportMapping {
  const titles = headers.map((header) => header.toLowerCase().replace(/[^a-z]/g, ''));
  const mapping: ImportMapping = {};
  for (const field of IMPORT_FIELDS) {
    const index = NAMES[field].map((name) => titles.indexOf(name)).find((at) => at >= 0);
    if (index !== undefined) mapping[field] = index;
  }
  return mapping;
}

const PAID: Record<string, boolean> = {
  '': false,
  yes: true,
  true: true,
  paid: true,
  '1': true,
  no: false,
  false: false,
  unpaid: false,
  pending: false,
  '0': false,
};
/** Null when the text says neither. */
export const readPaid = (text: string): boolean | null => PAID[text.trim().toLowerCase()] ?? null;

/** A whole number above zero, or null. */
export const readQuantity = (text: string): number | null =>
  /^[1-9]\d{0,4}$/.test(text.trim()) ? Number(text) : null;
