import { Role } from './constants.js';

export const PERMISSIONS = [
  'org:read',
  'org:update',
  'org:delete',
  'members:read',
  'members:invite',
  'members:update_role',
  'members:remove',
  'projects:read',
  'projects:create',
  'projects:update',
  'projects:delete',
  'apikeys:read',
  'apikeys:manage',
  'recordings:read',
  'recordings:delete',
  'bugs:read',
  'bugs:create',
  'bugs:update',
  'bugs:delete',
  'comments:create',
  'attachments:manage',
  'audit:read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ROLE_MATRIX: Record<Role, ReadonlySet<Permission>> = {
  owner: new Set(PERMISSIONS),
  admin: new Set([
    'org:read',
    'org:update',
    'members:read',
    'members:invite',
    'members:update_role',
    'members:remove',
    'projects:read',
    'projects:create',
    'projects:update',
    'projects:delete',
    'apikeys:read',
    'apikeys:manage',
    'recordings:read',
    'recordings:delete',
    'bugs:read',
    'bugs:create',
    'bugs:update',
    'bugs:delete',
    'comments:create',
    'attachments:manage',
    'audit:read',
  ]),
  developer: new Set([
    'org:read',
    'members:read',
    'projects:read',
    'apikeys:read',
    'recordings:read',
    'bugs:read',
    'bugs:create',
    'bugs:update',
    'comments:create',
    'attachments:manage',
  ]),
  viewer: new Set([
    'org:read',
    'members:read',
    'projects:read',
    'recordings:read',
    'bugs:read',
    'comments:create',
  ]),
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_MATRIX[role]?.has(permission) ?? false;
}

const ROLE_RANK: Record<Role, number> = {
  owner: 4,
  admin: 3,
  developer: 2,
  viewer: 1,
};

export function canManageRole(actorRole: Role, targetRole: Role): boolean {
  if (actorRole === 'owner') return true;
  if (actorRole === 'admin') {
    return ROLE_RANK[targetRole] < ROLE_RANK.owner;
  }
  return false;
}

export function getPermissionsForRole(role: Role): Permission[] {
  return Array.from(ROLE_MATRIX[role] ?? []);
}
