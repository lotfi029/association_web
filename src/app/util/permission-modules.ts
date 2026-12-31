import { arabicIncludes } from './arabic-normalize';
import { countAr } from './date';
import { enumLabel } from './enum-labels';

/** The modules of the permissions as their pages name them. The families' permissions are `Inventory.Beneficiaries.*` in the
 * API, for its age. */
export const PERMISSION_MODULES: readonly { readonly label: string; readonly prefixes: readonly string[] }[] = [
  { label: 'الموارد البشرية', prefixes: ['HR.'] },
  { label: 'الأدوار والإعدادات', prefixes: ['Identity.', 'Settings.', 'Notifications.'] },
  { label: 'الأسر والكفالات', prefixes: ['Inventory.Beneficiaries.', 'Beneficiaries.'] },
  { label: 'المخزون', prefixes: ['Inventory.'] },
  { label: 'المطبخ', prefixes: ['Kitchen.'] },
  { label: 'الحسابات', prefixes: ['Finance.'] },
];

/** The module a permission of the catalog is shown under. */
export function permissionModuleAr(entry: { readonly permission: string; readonly module: string }): string {
  return PERMISSION_MODULES.find((m) => m.prefixes.some((p) => entry.permission.startsWith(p)))?.label ?? enumLabel('permissionModule', entry.module);
}

export const permissionCountAr = (n: number): string => countAr(n, 'صلاحية واحدة', 'صلاحيتان', 'صلاحيات', 'صلاحية');

/** A search over the permissions reads the name, the module and what the permission is about; letters are folded. */
export function permissionMatches(
  entry: { readonly permission: string; readonly module: string; readonly entity: string; readonly labelAr: string },
  query: string,
): boolean {
  return arabicIncludes(`${entry.labelAr} ${permissionModuleAr(entry)} ${enumLabel('permissionEntity', `${entry.module}.${entry.entity}`)}`, query);
}
