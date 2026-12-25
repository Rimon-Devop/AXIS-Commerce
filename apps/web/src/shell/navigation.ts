import type { Permission } from '@axis/contracts/permissions';
import {
  ChartLine,
  FileText,
  LayoutDashboard,
  RadioTower,
  ReceiptText,
  Tag,
  Truck,
  UsersRound,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';

interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  permission: Permission;
}

/** Only screens that work. */
export const NAVIGATION: NavItem[] = [
  { label: 'Overview', path: 'overview', icon: LayoutDashboard, permission: 'overview:read' },
  { label: 'Sales', path: 'sales', icon: ChartLine, permission: 'reports:read' },
  { label: 'Orders', path: 'orders', icon: ReceiptText, permission: 'orders:read' },
  { label: 'Fulfillment', path: 'fulfillment', icon: Truck, permission: 'orders:read' },
  { label: 'Products', path: 'products', icon: Tag, permission: 'products:read' },
  { label: 'Inventory', path: 'inventory', icon: Warehouse, permission: 'inventory:read' },
  { label: 'Customers', path: 'customers', icon: UsersRound, permission: 'customers:read' },
  { label: 'Reports', path: 'reports', icon: FileText, permission: 'reports:read' },
  { label: 'Pixels and events', path: 'marketing', icon: RadioTower, permission: 'pixels:read' },
];

/** Shown as plain text, never as links. */
export const PLANNED = ['Integrations and activity'];
