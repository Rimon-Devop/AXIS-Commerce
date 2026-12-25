export const ROLES = [
  'owner',
  'operations',
  'inventory',
  'marketing',
  'support',
  'viewer',
] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'workspace:read',
  'overview:read',
  'orders:read',
  'orders:write',
  'orders:note',
  'products:read',
  'products:write',
  'inventory:read',
  'inventory:write',
  'locations:write',
  'customers:read',
  'customers:write',
  'reports:read',
  'reports:export',
  'pixels:read',
  'pixels:write',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Only permissions that guard a real endpoint are listed. Later phases extend this table. */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  operations: [
    'workspace:read',
    'overview:read',
    'orders:read',
    'orders:write',
    'orders:note',
    'products:read',
    'inventory:read',
    'customers:read',
    'customers:write',
    'reports:read',
    'reports:export',
  ],
  inventory: [
    'workspace:read',
    'overview:read',
    'orders:read',
    'products:read',
    'products:write',
    'inventory:read',
    'inventory:write',
    'locations:write',
    'reports:read',
  ],
  marketing: [
    'workspace:read',
    'overview:read',
    'products:read',
    'reports:read',
    'reports:export',
    'pixels:read',
    'pixels:write',
  ],
  support: [
    'workspace:read',
    'orders:read',
    'orders:note',
    'products:read',
    'customers:read',
    'customers:write',
  ],
  viewer: [
    'workspace:read',
    'overview:read',
    'orders:read',
    'products:read',
    'inventory:read',
    'customers:read',
    'reports:read',
  ],
};

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Workspace owner',
  operations: 'Operations manager',
  inventory: 'Inventory manager',
  marketing: 'Marketing analyst',
  support: 'Support agent',
  viewer: 'Viewer',
};
