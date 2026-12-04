import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField } from '@ui/field/field';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

/**
 * PNK (D4): «إعدادات الإنتاج» — the default fund and warehouse a new production line starts with. Read with
 * `Kitchen.Settings.View`, saved with `Kitchen.Settings.Update`. A line can still choose its own; the line create window's
 * «اختر المخزن / الصندوق الافتراضي» boxes fill these values.
 */
@Component({
  selector: 'app-production-settings-tab',
  imports: [AmsButton, AmsCard, AmsField],
  template: `
    <div class="pagehead">
      <div>
        <h1>إعدادات الإنتاج</h1>
        <p>الصندوق والمخزن اللذان يبدأ بهما كل بند إنتاج جديد. يمكن تغييرهما في البند نفسه.</p>
      </div>
    </div>

    @if (settings.error()) {
      <p class="ams-error" role="alert">
        تعذّر تحميل الإعدادات.
        <ams-button variant="ghost" (click)="settings.reload()">إعادة المحاولة</ams-button>
      </p>
    } @else {
      <ams-card heading="القيم الافتراضية">
        <div class="ps-grid">
          <ams-field
            kind="select"
            label="الصندوق الافتراضي"
            emptyLabel="بدون صندوق افتراضي"
            [options]="fundOptions()"
            [value]="fundId()"
            [disabled]="!canEdit()"
            (valueChange)="fundId.set($any($event) || null)"
          />
          <ams-field
            kind="select"
            label="المخزن الافتراضي"
            emptyLabel="بدون مخزن افتراضي"
            [options]="warehouseOptions()"
            [value]="warehouseId()"
            [disabled]="!canEdit()"
            (valueChange)="warehouseId.set($any($event) || null)"
          />
        </div>
        @if (canEdit()) {
          <div class="ps-actions">
            <ams-button [disabled]="saving() || !dirty()" (click)="save()">حفظ</ams-button>
          </div>
        }
      </ams-card>
    }
  `,
  styles: `
    .ps-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 16px;
    }
    .ps-actions {
      display: flex;
      justify-content: flex-start;
      margin-top: 16px;
    }
  `,
})
export class ProductionSettingsTab {
  private readonly api = inject(KitchenProductionApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toasts = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  readonly canEdit = computed(() => this.permissions.has(KitchenPermissions.Settings.Update));

  readonly settings = safeRxResource({ params: () => true, stream: () => this.api.settings() });
  private readonly funds = safeRxResource({ params: () => true, stream: () => this.lookups.funds() });
  private readonly warehouses = safeRxResource({ params: () => true, stream: () => this.lookups.warehouses('All') });

  readonly fundId = signal<string | null>(null);
  readonly warehouseId = signal<string | null>(null);
  readonly saving = signal(false);

  readonly fundOptions = computed(() => {
    const current = this.settings.value()?.defaultFundId;
    return (this.funds.value() ?? [])
      .filter((f) => f.isActive || f.id === current)
      .map((f) => ({ value: f.id, label: f.nameAr }));
  });

  readonly warehouseOptions = computed(() => {
    const current = this.settings.value()?.defaultWarehouseId;
    return (this.warehouses.value() ?? [])
      .filter((w) => w.isActive || w.id === current)
      .map((w) => ({ value: w.id, label: w.nameAr }));
  });

  readonly dirty = computed(() => {
    const s = this.settings.value();
    return (s?.defaultFundId ?? null) !== this.fundId() || (s?.defaultWarehouseId ?? null) !== this.warehouseId();
  });

  constructor() {
    effect(() => {
      const s = this.settings.value();
      if (!s) return;
      this.fundId.set(s.defaultFundId ?? null);
      this.warehouseId.set(s.defaultWarehouseId ?? null);
    });
  }

  async save(): Promise<void> {
    this.saving.set(true);
    try {
      await firstValueFrom(
        this.api.updateSettings({ defaultFundId: this.fundId(), defaultWarehouseId: this.warehouseId() }),
      );
      this.toasts.show('حُفظت إعدادات الإنتاج.', 'success');
      this.settings.reload();
    } catch (e) {
      this.toasts.show(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.', 'danger');
    } finally {
      this.saving.set(false);
    }
  }
}
