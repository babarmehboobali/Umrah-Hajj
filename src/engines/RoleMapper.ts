export type LegacyRole = 'leader' | 'member' | 'elderly';
export type GroupRole = 'pilgrim' | 'group_leader' | 'family_head' | 'mutawwif';
export type AnyRoleInput = LegacyRole | GroupRole | string | null | undefined;

export interface RoleMetadata {
  role: GroupRole;
  isAdmin: boolean;
  isElderlyFlagRecommended: boolean;
  i18nKey: string;
}

const ROLE_MAP: Record<string, GroupRole> = {
  leader: 'group_leader',
  group_leader: 'group_leader',
  member: 'pilgrim',
  pilgrim: 'pilgrim',
  elderly: 'pilgrim',
  family_head: 'family_head',
  mutawwif: 'mutawwif',
};

export function normalizeRole(raw: AnyRoleInput): GroupRole {
  if (!raw || typeof raw !== 'string') return 'pilgrim';
  const cleaned = raw.trim().toLowerCase();
  return ROLE_MAP[cleaned] ?? 'pilgrim';
}

export function migrateLegacyRole(raw: AnyRoleInput): {
  role: GroupRole;
  preserveSeniorMode: boolean;
} {
  const cleaned = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return {
    role: normalizeRole(cleaned),
    preserveSeniorMode: cleaned === 'elderly',
  };
}

export function isAdminRole(role: GroupRole): boolean {
  return role === 'group_leader' || role === 'mutawwif';
}

export function canManageFamilySubgroup(role: GroupRole): boolean {
  return role === 'group_leader' || role === 'mutawwif' || role === 'family_head';
}

export function getRoleMetadata(raw: AnyRoleInput): RoleMetadata {
  const role = normalizeRole(raw);
  const i18nMap: Record<GroupRole, string> = {
    pilgrim: 'rolePilgrim',
    group_leader: 'roleGroupLeader',
    family_head: 'roleFamilyHead',
    mutawwif: 'roleMutawwif',
  };
  return {
    role,
    isAdmin: isAdminRole(role),
    isElderlyFlagRecommended: typeof raw === 'string' && raw.trim().toLowerCase() === 'elderly',
    i18nKey: i18nMap[role],
  };
}
