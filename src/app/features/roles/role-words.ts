import type { PillVariant } from '@ui/pill/pill';
import { countAr } from '@util/date';
import { PERMISSION_MODULES, permissionCountAr, permissionModuleAr } from '@util/permission-modules';
import type { PermissionCatalogEntry, RoleSummary } from './models/role.model';

/** The groups of «الأدوار والصلاحيات»: the areas of the roles plan (the API's `RoleAreas`), then the association's own roles. */
export const ROLE_GROUPS: readonly { readonly area: string | null; readonly label: string }[] = [
  { area: 'System', label: 'النظام' },
  { area: 'Oversight', label: 'الرقابة' },
  { area: 'Beneficiaries', label: 'المستفيدون' },
  { area: 'Sponsorships', label: 'الكفالات' },
  { area: 'Inventory', label: 'المخزون' },
  { area: 'Finance', label: 'المالية' },
  { area: 'Kitchen', label: 'المطبخ' },
  { area: null, label: 'أدوار أضافتها الجمعية' },
];

/** The group a role is in; an area this page does not know yet keeps its role in sight, in the last group. */
export function roleGroup(role: Pick<RoleSummary, 'area'>): (typeof ROLE_GROUPS)[number] {
  return ROLE_GROUPS.find((g) => g.area === role.area) ?? ROLE_GROUPS[ROLE_GROUPS.length - 1];
}

export interface RoleKind {
  readonly label: string;
  readonly tone: PillVariant;
}

/** Where a role stands against its definition. */
export function roleKind(role: Pick<RoleSummary, 'isDefault' | 'matchesDefault'>): RoleKind {
  if (!role.isDefault) return { label: 'أضافته الجمعية', tone: 'neutral' };
  return role.matchesDefault ? { label: 'افتراضي', tone: 'accent' } : { label: 'معدّل', tone: 'warning' };
}

/** «مدير النظام»: it always manages permissions, and it is no start for a new role. */
export const isAdminRole = (role: Pick<RoleSummary, 'name'>): boolean => role.name === 'Admin';

export const roleDescription = (role: Pick<RoleSummary, 'description'>): string => role.description || 'لا يوجد وصف';

export const membersAr = (n: number): string => (n === 0 ? 'لا أعضاء' : countAr(n, 'عضو واحد', 'عضوان', 'أعضاء', 'عضوًا'));
export const permissionsAr = (n: number): string => (n === 0 ? 'بلا صلاحيات' : permissionCountAr(n));

/** How many people a change to a role reaches; null while its members load, or when they did not. */
export function reachAr(members: number | null): string {
  if (members === null) return 'يسري على كل أعضاء الدور.';
  return members === 0 ? 'لا أعضاء في الدور الآن.' : `يسري على ${countAr(members, 'عضو واحد', 'عضوين', 'أعضاء', 'عضوًا')} في الدور.`;
}
/** When it reaches who is signed in. */
export const CHANGE_TIMING = 'من هو داخل النظام الآن تصله الصلاحية المضافة خلال ربع ساعة، وتزول عنه المحذوفة خلال دقيقة.';

export interface ModuleShare {
  readonly label: string;
  readonly held: number;
  readonly total: number;
}

/** What a role covers in each module, the modules it does not reach left out. */
export function moduleShares(effective: readonly string[], catalog: readonly PermissionCatalogEntry[]): readonly ModuleShare[] {
  const held = new Set(effective);
  const shares = new Map(PERMISSION_MODULES.map((m) => [m.label, { held: 0, total: 0 }]));
  for (const entry of catalog) {
    const label = permissionModuleAr(entry);
    const share = shares.get(label) ?? { held: 0, total: 0 };
    shares.set(label, { held: share.held + (held.has(entry.permission) ? 1 : 0), total: share.total + 1 });
  }
  return [...shares].map(([label, share]) => ({ label, ...share })).filter((s) => s.held > 0);
}
