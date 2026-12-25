export const ROLES = [
  'owner',
  'operations',
  'inventory',
  'marketing',
  'support',
  'viewer',
] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = ['workspace:read', 'overview:read', 'orders:read'] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Only permissions that guard a real endpoint are listed. Later phases extend this table. */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: ['workspace:read', 'overview:read', 'orders:read'],
  operations: ['workspace:read', 'overview:read', 'orders:read'],
  inventory: ['workspace:read', 'overview:read', 'orders:read'],
  marketing: ['workspace:read', 'overview:read'],
  support: ['workspace:read', 'orders:read'],
  viewer: ['workspace:read', 'overview:read', 'orders:read'],
};

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Workspace owner',
  operations: 'Operations manager',
  inventory: 'Inventory manager',
  marketing: 'Marketing analyst',
  support: 'Support agent',
  viewer: 'Viewer',
};
