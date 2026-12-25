import type { Permission } from '@axis/contracts/permissions';
import { LayoutDashboard, type LucideIcon } from 'lucide-react';

interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  permission: Permission;
}

/** Only screens that work. */
export const NAVIGATION: NavItem[] = [
  { label: 'Overview', path: 'overview', icon: LayoutDashboard, permission: 'overview:read' },
];

/** Shown as plain text, never as links. */
export const PLANNED = [
  'Orders and fulfillment',
  'Products',
  'Inventory',
  'Customers',
  'Sales and reports',
  'Pixels and events',
  'Integrations and activity',
];
