import type { PillVariant } from '@ui/pill/pill';
import { countAr } from '@util/date';
import { enumLabel } from '@util/enum-labels';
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

export const roleDescription = (role: Pick<RoleSummary, 'description'>): string => role.description || 'لا يوجد وصف';

export const membersAr = (n: number): string => (n === 0 ? 'لا أعضاء' : countAr(n, 'عضو واحد', 'عضوان', 'أعضاء', 'عضوًا'));
export const permissionsAr = (n: number): string => (n === 0 ? 'بلا صلاحيات' : countAr(n, 'صلاحية واحدة', 'صلاحيتان', 'صلاحيات', 'صلاحية'));

/** The modules as their pages name them. The families' permissions are `Inventory.Beneficiaries.*` in the API, for its age. */
const MODULES: readonly { readonly label: string; readonly prefixes: readonly string[] }[] = [
  { label: 'الموارد البشرية', prefixes: ['HR.'] },
  { label: 'الأدوار والإعدادات', prefixes: ['Identity.', 'Settings.'] },
  { label: 'الأسر والكفالات', prefixes: ['Inventory.Beneficiaries.', 'Beneficiaries.'] },
  { label: 'المخزون', prefixes: ['Inventory.'] },
  { label: 'المطبخ', prefixes: ['Kitchen.'] },
  { label: 'الحسابات', prefixes: ['Finance.'] },
];

export interface ModuleShare {
  readonly label: string;
  readonly held: number;
  readonly total: number;
}

/** What a role covers in each module, the modules it does not reach left out. */
export function moduleShares(effective: readonly string[], catalog: readonly PermissionCatalogEntry[]): readonly ModuleShare[] {
  const held = new Set(effective);
  const shares = new Map(MODULES.map((m) => [m.label, { held: 0, total: 0 }]));
  for (const { permission, module } of catalog) {
    const label = MODULES.find((m) => m.prefixes.some((p) => permission.startsWith(p)))?.label ?? enumLabel('permissionModule', module);
    const share = shares.get(label) ?? { held: 0, total: 0 };
    shares.set(label, { held: share.held + (held.has(permission) ? 1 : 0), total: share.total + 1 });
  }
  return [...shares].map(([label, share]) => ({ label, ...share })).filter((s) => s.held > 0);
}
