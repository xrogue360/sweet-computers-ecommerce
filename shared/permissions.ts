/**
 * Role & permission catalogue — single source of truth for server checks,
 * the base seed and client-side UI gating (UI gating is cosmetic only;
 * every protected endpoint re-checks permissions on the server).
 */
export const PERMISSIONS = {
  'dashboard.view': 'View admin dashboard and reports',
  'products.read': 'View products (including cost prices)',
  'products.write': 'Create, edit and delete products',
  'categories.write': 'Manage categories and brands',
  'inventory.read': 'View inventory and audit history',
  'inventory.write': 'Adjust stock',
  'orders.read': 'View orders',
  'orders.write': 'Update order status, shipments and notes',
  'orders.refund': 'Process cancellations and refunds',
  'payments.verify': 'Confirm manual bank-transfer payments',
  'customers.read': 'View customers',
  'customers.write': 'Edit or deactivate customers',
  'promotions.write': 'Manage coupons, promotions and banners',
  'reviews.moderate': 'Moderate reviews',
  'newsletter.manage': 'Manage newsletter subscribers',
  'support.manage': 'Handle support tickets',
  'staff.manage': 'Manage staff accounts and roles',
  'settings.write': 'Edit store settings, branding, policies and payment configuration',
  'audit.read': 'View audit logs',
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as PermissionKey[];

interface RoleDef {
  name: string;
  description: string;
  permissions: readonly PermissionKey[];
}

export const ROLES = {
  super_admin: {
    name: 'Super Admin',
    description: 'Full access, including staff and role management',
    permissions: ALL_PERMISSIONS,
  },
  administrator: {
    name: 'Administrator',
    description: 'Runs the store day to day; cannot manage staff',
    permissions: ALL_PERMISSIONS.filter((p) => p !== 'staff.manage'),
  },
  sales_manager: {
    name: 'Sales Manager',
    description: 'Orders, payments, customers, promotions and reports',
    permissions: [
      'dashboard.view',
      'products.read',
      'orders.read',
      'orders.write',
      'orders.refund',
      'payments.verify',
      'customers.read',
      'promotions.write',
      'newsletter.manage',
      'reviews.moderate',
    ],
  },
  inventory_manager: {
    name: 'Inventory Manager',
    description: 'Products, categories and stock',
    permissions: [
      'dashboard.view',
      'products.read',
      'products.write',
      'categories.write',
      'inventory.read',
      'inventory.write',
      'orders.read',
    ],
  },
  customer_support: {
    name: 'Customer Support',
    description: 'Support tickets, order look-ups and reviews',
    permissions: ['orders.read', 'customers.read', 'support.manage', 'reviews.moderate'],
  },
} satisfies Record<string, RoleDef>;

export type RoleKey = keyof typeof ROLES;
export const ROLE_KEYS = Object.keys(ROLES) as RoleKey[];

/** Any staff permission at all grants access to the /admin shell. */
export function isStaff(permissions: readonly string[]): boolean {
  return permissions.length > 0;
}
