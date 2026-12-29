import { Component, inject, viewChild, viewChildren } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import type { InventorySettingItem } from '@data/inventory/models/inventory.model';
import { AmsCard } from '@ui/card/card';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { safeHttpResource } from '@util/safe-resource';
import { InventoryBalanceCheck } from './balance-check';
import { SETTING_GROUPS } from './inventory-settings';
import { InventorySettingCard } from './setting-card';

/**
 * The settings of the inventory (`/inventory/setup?tab=settings`, `Inventory.Settings.Manage`; association_docs#247): a card
 * each kind of work, each with one save button, and the check of the balances for who may see them (`Inventory.Stock.View`).
 */
@Component({
  selector: 'app-inventory-settings-page',
  imports: [AmsCard, AmsLeaveConfirm, AmsLoadError, AmsLoading, AmsPageFrame, InventoryBalanceCheck, InventorySettingCard],
  templateUrl: './inventory-settings-page.html',
  styleUrl: './inventory-settings-page.scss',
})
export class InventorySettingsPage implements AsksBeforeLeaving {
  protected readonly groups = SETTING_GROUPS;
  protected readonly canCheck = inject(PermissionService).has(InventoryPermissions.Stock.View);
  protected readonly settings = safeHttpResource<readonly InventorySettingItem[]>(() => '/api/inventory/settings');

  /** One that is saved: the card shows it without reading them all again. */
  protected keep(saved: { readonly key: string; readonly value: string }): void {
    this.settings.value.update((items) => items?.map((i) => (i.key === saved.key ? { ...i, value: saved.value } : i)));
  }

  private readonly cards = viewChildren(InventorySettingCard);
  private readonly leave = viewChild.required(AmsLeaveConfirm);

  /** The route's `leaveGuard` asks here, about every card. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.cards().some((c) => c.saving()), changed: this.cards().some((c) => c.changed()) });
  }
}
