import { inject } from '@angular/core';
import { type Observable, catchError, combineLatest, map, of, startWith } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ItemAttributesApiService } from '@data/inventory/item-attributes-api.service';
import { ItemGroupsApiService } from '@data/inventory/item-groups-api.service';
import { UomsApiService } from '@data/inventory/uoms-api.service';
import { WarehousesApiService } from '@data/inventory/warehouses-api.service';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import { BALANCE_CHECK, SETTING_NAMES } from './inventory-settings';

/**
 * What the search of the inventory's «الإعدادات» also finds a section by, beside its name: the names in its list, or of its
 * settings. Reads only the sections it is given (the ones the caller may open), with the calls the sections make themselves; a
 * list is searched as soon as it is read, so a slow or failed one keeps nothing back. Called in an injection context (the hub page's).
 */
export function setupKeywords(sectionIds: readonly string[]): Observable<Readonly<Record<string, readonly string[]>>> {
  const warehouses = inject(WarehousesApiService);
  const groups = inject(ItemGroupsApiService);
  const attributes = inject(ItemAttributesApiService);
  const uoms = inject(UomsApiService);
  const suppliers = inject(SuppliersApiService);
  const seesBalances = inject(PermissionService).has(InventoryPermissions.Stock.View);
  const named = (rows: Observable<readonly { readonly nameAr: string }[]>) => rows.pipe(map((list) => list.map((r) => r.nameAr)));

  const read: Readonly<Record<string, () => Observable<readonly string[]>>> = {
    warehouses: () => named(warehouses.list(true, 'All')),
    categories: () => named(warehouses.categories(true)),
    groups: () => named(groups.list(true)),
    attributes: () => attributes.list(true).pipe(map((list) => list.flatMap((a) => [a.nameAr, ...a.values.map((v) => v.value)]))),
    uoms: () => named(uoms.list(true)),
    'supplier-types': () => named(suppliers.types(true)),
    settings: () => of(seesBalances ? [...SETTING_NAMES, BALANCE_CHECK] : SETTING_NAMES),
  };
  const none: readonly string[] = [];
  const reads = Object.fromEntries(
    sectionIds.filter((id) => id in read).map((id) => [id, read[id]().pipe(startWith(none), catchError(() => of(none)))]),
  );
  return Object.keys(reads).length ? combineLatest(reads) : of({});
}
