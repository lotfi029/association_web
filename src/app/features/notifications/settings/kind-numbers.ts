import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Observable, defer, filter, finalize, forkJoin, map, switchMap, take, tap } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, InventoryPermissions, KitchenPermissions, NotificationsPermissions } from '@core/permissions/permissions';
import { FinanceSettingsApiService } from '@data/finance/finance-settings-api.service';
import { CHECK_AFTER_DAYS_BOUNDS, FINANCE_SETTING_KEYS } from '@data/finance/models/finance-setting.model';
import { IdentitySettingsApiService } from '@data/identity/identity-settings-api.service';
import { InventorySettingsApiService } from '@data/inventory/inventory-settings-api.service';
import { INVENTORY_SETTING_KEYS, LENDING_DAYS_BOUNDS } from '@data/inventory/models/inventory.model';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { KITCHEN_NUMBER_BOUNDS } from '@data/kitchen/models/kv2.model';
import { NotificationsApiService } from '@data/notifications/notifications-api.service';

/** The number a kind follows, as «المواعيد للجميع» shows it. */
export interface KindNumber {
  readonly kind: number;
  readonly value: number;
  readonly least: number;
  readonly most: number;
  /** It counts hours; every other counts days. */
  readonly inHours?: boolean;
}

/** Where some of the numbers live, and are changed. */
interface NumberStore {
  /** The caller may read and change them: a store they may not is not asked. */
  readonly allowed: () => boolean;
  readonly read: () => Observable<readonly KindNumber[]>;
  readonly save: (kind: number, value: number) => Observable<void>;
}

/** The numbers that were settings of the inventory before the center. */
const LENDING = [
  { kind: 13, key: INVENTORY_SETTING_KEYS.LendingDueSoonDays },
  { kind: 14, key: INVENTORY_SETTING_KEYS.LendingOpenFollowUpDays },
] as const;

/** The kitchen's numbers (association_docs#300, #301). */
const KITCHEN = [
  { kind: 19, key: 'mealsExpiringHours', inHours: true },
  { kind: 21, key: 'lineShortDays', inHours: false },
  { kind: 23, key: 'lineFinishDays', inHours: false },
  { kind: 25, key: 'draftOrderDays', inHours: false },
] as const;

const ACCOUNT_NOT_CHECKED = 32;
const ENDING_EXCEPTION = 37;

/** The numbers of the kinds (association_docs#296), each read and changed where it lives. A module that keeps a number of its own is one more
 * store here. The open window provides it. */
@Injectable()
export class KindNumbers {
  private readonly permissions = inject(PermissionService);
  private readonly center = inject(NotificationsApiService);
  private readonly inventory = inject(InventorySettingsApiService);
  private readonly kitchen = inject(KitchenProductionApiService);
  private readonly finance = inject(FinanceSettingsApiService);
  private readonly identity = inject(IdentitySettingsApiService);
  /** The saves that are not answered yet. */
  private readonly pending = new BehaviorSubject(0);

  private readonly stores: readonly NumberStore[] = [
    {
      allowed: () => true,
      read: () => this.center.days().pipe(map((days) => days.map((d) => ({ kind: d.kind, value: d.days, least: 1, most: 365 })))),
      save: (kind, value) => this.center.setDays(kind, value),
    },
    {
      allowed: () => this.permissions.has(InventoryPermissions.Settings.Manage),
      read: () =>
        this.inventory.all().pipe(
          map((settings) =>
            LENDING.flatMap(({ kind, key }) => {
              const setting = settings.find((s) => s.key === key);
              const { min, max } = LENDING_DAYS_BOUNDS[key];
              return setting ? [{ kind, value: Number(setting.value), least: min, most: max }] : [];
            }),
          ),
        ),
      save: (kind, value) => this.inventory.update(LENDING.find((n) => n.kind === kind)!.key, String(value)),
    },
    {
      allowed: () => this.permissions.has(KitchenPermissions.Settings.View) && this.permissions.has(KitchenPermissions.Settings.Update),
      read: () =>
        this.kitchen.settings().pipe(
          map((settings) =>
            KITCHEN.flatMap(({ kind, key, inHours }) => {
              const value = settings[key];
              const { min, max } = KITCHEN_NUMBER_BOUNDS[key];
              return value === undefined ? [] : [{ kind, value, least: min, most: max, inHours }];
            }),
          ),
        ),
      // A null leaves the warehouse as it is, and so does every number that is left out.
      save: (kind, value) => this.kitchen.updateSettings({ defaultWarehouseId: null, [KITCHEN.find((n) => n.kind === kind)!.key]: value }).pipe(map(() => undefined)),
    },
    {
      allowed: () => this.permissions.has(FinancePermissions.Settings.Manage),
      read: () =>
        this.finance.list().pipe(
          map((settings) =>
            settings
              .filter((s) => s.key === FINANCE_SETTING_KEYS.AccountsCheckAfterDays)
              .map((s) => ({ kind: ACCOUNT_NOT_CHECKED, value: Number(s.value), least: CHECK_AFTER_DAYS_BOUNDS.min, most: CHECK_AFTER_DAYS_BOUNDS.max })),
          ),
        ),
      save: (_, days) => this.finance.update(FINANCE_SETTING_KEYS.AccountsCheckAfterDays, String(days)),
    },
    {
      allowed: () => true,
      read: () => this.identity.exceptionNotice().pipe(map(({ days }) => [{ kind: ENDING_EXCEPTION, value: days, least: 1, most: 365 }])),
      save: (_, days) => this.identity.saveExceptionNotice({ days }),
    },
  ];
  private readonly storeOf = new Map<number, NumberStore>();

  /** «المواعيد للجميع» is this person's to change. */
  readonly allowed = (): boolean => this.permissions.has(NotificationsPermissions.Settings.Manage);

  /** `read` once the saves on their way are in: a number that was just changed is never read as it was. */
  afterSaves<T>(read: () => Observable<T>): Observable<T> {
    return this.pending.pipe(filter((n) => n === 0), take(1), switchMap(read));
  }

  all(): Observable<readonly KindNumber[]> {
    const stores = this.stores.filter((s) => s.allowed());
    return this.afterSaves(() =>
      forkJoin(stores.map((s) => s.read().pipe(tap((rows) => rows.forEach((r) => this.storeOf.set(r.kind, s)))))).pipe(map((parts) => parts.flat())),
    );
  }

  save(kind: number, value: number): Observable<void> {
    return defer(() => {
      this.pending.next(this.pending.value + 1);
      return this.storeOf.get(kind)!.save(kind, value).pipe(finalize(() => this.pending.next(this.pending.value - 1)));
    });
  }
}
