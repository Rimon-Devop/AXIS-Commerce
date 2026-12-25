import type { Permission } from '@axis/contracts/permissions';
import {
  Activity,
  Cable,
  ChartLine,
  FileText,
  LayoutDashboard,
  RadioTower,
  ReceiptText,
  Settings,
  Tag,
  Truck,
  Undo2,
  UsersRound,
  Warehouse,
  Workflow,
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
  { label: 'Returns', path: 'returns', icon: Undo2, permission: 'returns:read' },
  { label: 'Products', path: 'products', icon: Tag, permission: 'products:read' },
  { label: 'Inventory', path: 'inventory', icon: Warehouse, permission: 'inventory:read' },
  { label: 'Customers', path: 'customers', icon: UsersRound, permission: 'customers:read' },
  { label: 'Reports', path: 'reports', icon: FileText, permission: 'reports:read' },
  { label: 'Pixels and events', path: 'marketing', icon: RadioTower, permission: 'pixels:read' },
  { label: 'Integrations', path: 'integrations', icon: Cable, permission: 'integrations:read' },
  { label: 'Activity', path: 'activity', icon: Activity, permission: 'activity:read' },
  { label: 'Automations', path: 'automations', icon: Workflow, permission: 'activity:read' },
  { label: 'Settings', path: 'settings', icon: Settings, permission: 'workspace:read' },
];

/** Shown as plain text, never as links. */
export const PLANNED = ['Suppliers and purchasing'];
