import { Component, computed, inject, input, output } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { LendingApiService } from '@data/inventory/lending-api.service';
import { AmsCheckList, type CheckListOption } from '@ui/check-list/check-list';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { safeRxResource } from '@util/safe-resource';

/** The most the server gives at once. */
const MOST = 200;

/** The devices of a «صنف عهدة» that are free in the warehouse a transfer leaves: those that are ticked move. */
@Component({
  selector: 'app-draft-devices',
  imports: [AmsCheckList, AmsLoadError, AmsLoading],
  template: `
    @if (!mayRead) {
      <p class="muted">اختيار الأجهزة يحتاج صلاحية الاطلاع على الإعارة.</p>
    } @else if (!warehouseId()) {
      <p class="muted">اختر المخزن الذي تخرج منه لتظهر أجهزته.</p>
    } @else if (read.error()) {
      <ams-load-error message="تعذّر تحميل الأجهزة." (retried)="read.reload()" />
    } @else if (read.isLoading()) {
      <ams-loading [rows]="1" />
    } @else {
      <ams-check-list label="الأجهزة التي تُنقل" emptyText="لا أجهزة متاحة من هذا الصنف في المخزن." [options]="options()" [value]="value()" (valueChange)="picked.emit($event)" />
      @if (more()) {
        <p class="muted">يظهر أول {{ most }} جهاز فقط.</p>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .muted {
      margin: 0;
      color: var(--text-3);
      font-size: var(--fs-sm);
    }
  `,
})
export class DraftDevices {
  private readonly api = inject(LendingApiService);
  protected readonly mayRead = inject(PermissionService).has(InventoryPermissions.Lending.View);
  protected readonly most = MOST;

  readonly itemId = input.required<string>();
  readonly warehouseId = input<string | null>(null);
  readonly value = input<readonly string[]>([]);
  readonly picked = output<readonly string[]>();

  protected readonly read = safeRxResource({
    params: () => (this.mayRead && this.warehouseId() ? { productId: this.itemId(), warehouseId: this.warehouseId() } : undefined),
    stream: ({ params }) => this.api.units({ ...params, status: 'Available', page: 0, pageSize: MOST }),
  });
  protected readonly more = computed(() => (this.read.value()?.totalCount ?? 0) > MOST);
  protected readonly options = computed<readonly CheckListOption[]>(() => {
    const free = (this.read.value()?.items ?? []).map((u) => ({ value: u.id, label: u.serialNumber ? `${u.unitNumber} · ${u.serialNumber}` : u.unitNumber }));
    // One that was ticked before and is not free any more stays in sight, so that it can be taken off.
    const gone = this.value().filter((id) => !free.some((o) => o.value === id));
    return [...free, ...gone.map((id) => ({ value: id, label: 'جهاز لم يعد متاحًا' }))];
  });
}
