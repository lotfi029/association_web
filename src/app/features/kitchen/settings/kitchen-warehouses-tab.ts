import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { KitchenWarehouseItem } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

/**
 * KL-B9 «مخازن المطبخ» — the warehouses a production line may use (API KL-A6). Read with `Kitchen.Settings.View`, changed
 * with `Kitchen.Settings.Update`. One warehouse is the default (a kitchen document with no line uses it); a warehouse that
 * open lines use can't be removed - the server says so and the message is shown as is.
 */
@Component({
  selector: 'app-kitchen-warehouses-tab',
  imports: [AmsButton, AmsCard, AmsConfirmDialog, AmsField, AmsPill],
  template: `
    <div class="pagehead">
      <div>
        <h1>مخازن المطبخ</h1>
        <p>المخازن التي يختار منها بند الإنتاج مخزنه. يسحب البند من رصيد مخزنه، ويُستلم فيه أمر شرائه.</p>
      </div>
    </div>

    @if (list.error()) {
      <p class="ams-error" role="alert">
        تعذّر تحميل مخازن المطبخ.
        <ams-button variant="ghost" (click)="list.reload()">إعادة المحاولة</ams-button>
      </p>
    } @else {
      @if (canEdit()) {
        <ams-card heading="إضافة مخزن">
          <div class="kw-add">
            <ams-field
              kind="select"
              label="المخزن"
              emptyLabel="اختر مخزنًا"
              [options]="addOptions()"
              [value]="pickId()"
              (valueChange)="pickId.set($any($event) || null)"
              data-testid="kw-pick"
            />
            <label class="kw-check">
              <input type="checkbox" [checked]="makeDefault()" (change)="makeDefault.set($any($event.target).checked)" />
              اجعله المخزن الافتراضي
            </label>
            <ams-button [disabled]="busy() || !pickId()" (click)="add()" data-testid="kw-add">إضافة</ams-button>
          </div>
        </ams-card>
      }

      <ams-card heading="المخازن المضافة">
        @if (!list.value()) {
          <p class="kw-muted">جارٍ التحميل…</p>
        } @else if (rows().length === 0) {
          <p class="kw-muted">لم يُضف أي مخزن بعد. لا يمكن إنشاء بند إنتاج قبل إضافة مخزن.</p>
        } @else {
          <ul class="kw-rows" data-testid="kw-rows">
            @for (r of rows(); track r.id) {
              <li class="kw-row">
                <div class="kw-row__main">
                  <b>{{ r.warehouseNameAr ?? '—' }}</b>
                  <span class="kw-row__meta">
                    @if (r.openLines > 0) {
                      بنود مفتوحة: {{ r.openLines }}
                    } @else {
                      لا بنود مفتوحة
                    }
                  </span>
                </div>
                @if (r.isDefault) {
                  <ams-pill variant="success">الافتراضي</ams-pill>
                }
                @if (!r.warehouseIsActive) {
                  <ams-pill variant="archived">غير نشط</ams-pill>
                }
                @if (canEdit()) {
                  <div class="kw-row__actions">
                    @if (!r.isDefault && r.warehouseIsActive) {
                      <ams-button variant="ghost" [disabled]="busy()" (click)="setDefault(r)">اجعله الافتراضي</ams-button>
                    }
                    @if (!r.isDefault) {
                      <ams-button variant="ghost" [disabled]="busy()" (click)="removing.set(r)">إزالة</ams-button>
                    }
                  </div>
                }
              </li>
            }
          </ul>
        }
      </ams-card>
    }

    <ams-confirm-dialog
      [open]="removing() !== null"
      title="إزالة المخزن من مخازن المطبخ"
      [description]="'لن يظهر «' + (removing()?.warehouseNameAr ?? '—') + '» عند إنشاء بند إنتاج. رصيده ومستنداته تبقى كما هي.'"
      confirmLabel="إزالة"
      [busy]="busy()"
      (confirmed)="remove()"
      (dismissed)="removing.set(null)"
    />
  `,
  styles: `
    .kw-add {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: var(--s3);
    }
    .kw-add ams-field {
      flex: 1 1 240px;
    }
    .kw-check {
      display: flex;
      align-items: center;
      gap: var(--s2);
      font-size: var(--fs-sm);
    }
    .kw-muted {
      margin: 0;
      color: var(--text-3);
    }
    .kw-rows {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .kw-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s2);
      padding: var(--s3) 0;
      border-bottom: 1px solid var(--border);
    }
    .kw-row:last-child {
      border-bottom: 0;
    }
    .kw-row__main {
      display: flex;
      flex-direction: column;
      flex: 1 1 200px;
    }
    .kw-row__meta {
      font-size: var(--fs-sm);
      color: var(--text-3);
    }
    .kw-row__actions {
      display: flex;
      gap: var(--s2);
    }
  `,
})
export class KitchenWarehousesTab {
  private readonly api = inject(KitchenProductionApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toasts = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  readonly canEdit = computed(() => this.permissions.has(KitchenPermissions.Settings.Update));

  readonly list = safeRxResource({ params: () => true, stream: () => this.api.kitchenWarehouses() });
  private readonly warehouses = safeRxResource({ params: () => true, stream: () => this.lookups.warehouses('All') });

  readonly pickId = signal<string | null>(null);
  readonly makeDefault = signal(false);
  readonly busy = signal(false);
  readonly removing = signal<KitchenWarehouseItem | null>(null);

  readonly rows = computed(() =>
    [...(this.list.value() ?? [])].sort(
      (a, b) => Number(b.isDefault) - Number(a.isDefault) || a.sortOrder - b.sortOrder,
    ),
  );

  readonly addOptions = computed(() => {
    const taken = new Set(this.rows().map((r) => r.warehouseId));
    return (this.warehouses.value() ?? [])
      .filter((w) => w.isActive && !taken.has(w.id))
      .map((w) => ({ value: w.id, label: w.nameAr }));
  });

  async add(): Promise<void> {
    const warehouseId = this.pickId();
    if (!warehouseId) return;
    await this.run(
      () => firstValueFrom(this.api.addKitchenWarehouse({ warehouseId, makeDefault: this.makeDefault() || this.rows().length === 0 })),
      'أُضيف المخزن إلى مخازن المطبخ.',
    );
    this.pickId.set(null);
    this.makeDefault.set(false);
  }

  async setDefault(r: KitchenWarehouseItem): Promise<void> {
    await this.run(() => firstValueFrom(this.api.setDefaultKitchenWarehouse(r.id)), 'تغيّر المخزن الافتراضي.');
  }

  async remove(): Promise<void> {
    const r = this.removing();
    if (!r) return;
    await this.run(() => firstValueFrom(this.api.removeKitchenWarehouse(r.id)), 'أُزيل المخزن من مخازن المطبخ.');
    this.removing.set(null);
  }

  private async run(action: () => Promise<unknown>, done: string): Promise<void> {
    this.busy.set(true);
    try {
      await action();
      this.toasts.show(done, 'success');
      this.list.reload();
    } catch (e) {
      this.toasts.show(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.', 'danger');
    } finally {
      this.busy.set(false);
    }
  }
}
