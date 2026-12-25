import { Check, Clock, LoaderCircle, PencilLine, X } from 'lucide-react';
import { REQUIRED_IMPORT_FIELDS, type ImportField } from '@axis/commerce-domain';
import type { Import } from '@axis/contracts';
import { Tag } from '../ui/status';

export const FIELD_NAMES: Record<ImportField, string> = {
  order: 'Order number',
  email: 'Email',
  sku: 'SKU',
  quantity: 'Quantity',
  name: 'Customer name',
  date: 'Order date',
  price: 'Unit price',
  paid: 'Paid',
};
const RULES: Record<ImportField, string> = {
  order: 'Never imported twice for the same store.',
  email: 'Decides which customer the order belongs to.',
  sku: 'A product this store sells.',
  quantity: 'A whole number.',
  name: 'Used for customers AXIS does not know yet.',
  date: 'As 2026-11-30. Today when missing.',
  price: 'Only compared. The price always comes from the catalogue.',
  paid: 'Yes or no. No when missing.',
};
const isRequired = (field: ImportField) =>
  (REQUIRED_IMPORT_FIELDS as readonly string[]).includes(field);
export const FIELD_RULES = (Object.keys(RULES) as ImportField[]).map(
  (field) => [field, isRequired(field), RULES[field]] as const,
);

const STATES = {
  uploaded: { tone: 'neutral', icon: PencilLine, children: 'Not checked' },
  checked: { tone: 'info', icon: Clock, children: 'Not confirmed' },
  running: { tone: 'info', icon: LoaderCircle, children: 'Importing' },
  done: { tone: 'positive', icon: Check, children: 'Imported' },
  failed: { tone: 'negative', icon: X, children: 'Stopped' },
} as const;
export const ImportTag = ({ state }: { state: Import['state'] }) => <Tag {...STATES[state]} />;
