import { InventoryPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import type { ItemSummary } from '@data/inventory/models/item.model';
import type { DrawerTab } from '@ui/drawer/drawer';

export type ItemTab = 'now' | 'moves' | 'data' | 'suppliers' | 'lending' | 'variants';

const { Reports, Stock, Transactions, Lending } = InventoryPermissions;
/** Each tab with what its reads need (any one of them); none = whoever opens the item. */
const TABS: readonly { readonly id: ItemTab; readonly label: string; readonly anyOf?: readonly string[]; readonly of?: (item: ItemSummary) => boolean }[] = [
  { id: 'now', label: 'الآن', anyOf: [Stock.View, Reports.View] },
  { id: 'moves', label: 'الحركات', anyOf: [Transactions.View, Reports.View] },
  { id: 'data', label: 'البيانات' },
  { id: 'suppliers', label: 'الموردون', anyOf: [SuppliersPermissions.SupplierProducts.View] },
  { id: 'lending', label: 'العهدة', anyOf: [Lending.View], of: (item) => item.isLendable },
  { id: 'variants', label: 'المتغيرات', of: (item) => item.kind === 'Template' },
];

/** The sections of the item's page before association_docs#235, whose addresses are kept: where each of them is now. */
const OLD_SECTIONS: Readonly<Record<string, ItemTab>> = { balance: 'now', links: 'moves', uoms: 'data', reorder: 'data' };

/** The tabs of an item, only those the person may read. */
export function itemTabs(item: ItemSummary, has: (permission: string) => boolean): readonly DrawerTab[] {
  return TABS.filter((t) => (!t.anyOf || t.anyOf.some((p) => has(p))) && (!t.of || t.of(item))).map(({ id, label }) => ({ id, label }));
}

/** The tab an address (`?section=`) names among `tabs`; the first one when it names none of them. */
export function itemTabOf(section: string | null, tabs: readonly DrawerTab[]): ItemTab {
  const asked = section && (OLD_SECTIONS[section] ?? section);
  return (tabs.find((t) => t.id === asked) ?? tabs[0]).id as ItemTab;
}
