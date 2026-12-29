import type { WarehouseType } from '@data/inventory/models/inventory.model';
import type { FieldOption } from '@ui/field/field';

const LABELS: Readonly<Record<WarehouseType, string>> = { Main: 'رئيسي', Branch: 'فرع', ColdStorage: 'تبريد', Other: 'أخرى' };

/** What kind of warehouse it is, in words; one the page does not know shows «—», never its Latin name. */
export const warehouseTypeLabel = (type: string): string => (type in LABELS ? LABELS[type as WarehouseType] : '—');

export const WAREHOUSE_TYPE_OPTIONS: readonly (FieldOption & { readonly value: WarehouseType })[] = (Object.keys(LABELS) as WarehouseType[]).map((value) => ({ value, label: LABELS[value] }));
