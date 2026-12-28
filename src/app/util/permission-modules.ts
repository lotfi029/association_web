import { enumLabel } from './enum-labels';

/** The modules of the permissions as their pages name them. The families' permissions are `Inventory.Beneficiaries.*` in the
 * API, for its age. */
export const PERMISSION_MODULES: readonly { readonly label: string; readonly prefixes: readonly string[] }[] = [
  { label: 'الموارد البشرية', prefixes: ['HR.'] },
  { label: 'الأدوار والإعدادات', prefixes: ['Identity.', 'Settings.'] },
  { label: 'الأسر والكفالات', prefixes: ['Inventory.Beneficiaries.', 'Beneficiaries.'] },
  { label: 'المخزون', prefixes: ['Inventory.'] },
  { label: 'المطبخ', prefixes: ['Kitchen.'] },
  { label: 'الحسابات', prefixes: ['Finance.'] },
];

/** The module a permission of the catalog is shown under. */
export function permissionModuleAr(entry: { readonly permission: string; readonly module: string }): string {
  return PERMISSION_MODULES.find((m) => m.prefixes.some((p) => entry.permission.startsWith(p)))?.label ?? enumLabel('permissionModule', entry.module);
}
