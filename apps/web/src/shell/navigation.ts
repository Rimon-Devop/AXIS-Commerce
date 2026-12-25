import type { Permission } from '@axis/contracts/permissions';
import { LayoutDashboard, ReceiptText, Tag, Warehouse, type LucideIcon } from 'lucide-react';

interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  permission: Permission;
}

/** Only screens that work. */
export const NAVIGATION: NavItem[] = [
  { label: 'Overview', path: 'overview', icon: LayoutDashboard, permission: 'overview:read' },
  { label: 'Orders', path: 'orders', icon: ReceiptText, permission: 'orders:read' },
  { label: 'Products', path: 'products', icon: Tag, permission: 'products:read' },
  { label: 'Inventory', path: 'inventory', icon: Warehouse, permission: 'inventory:read' },
];

/** Shown as plain text, never as links. */
export const PLANNED = [
  'Fulfillment queue',
  'Customers',
  'Sales and reports',
  'Pixels and events',
  'Integrations and activity',
];
