import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { WarehouseCategorySummary } from '@data/inventory/models/inventory.model';
import { WarehousesApiService } from '@data/inventory/warehouses-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField } from '@ui/field/field';
import { AmsOrderCell, swapOrders } from '@ui/order-cell/order-cell';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

/**
 * PNK: «الفئات» in the inventory's «الإعدادات» — warehouse categories (`/api/inventory/warehouse-categories`, inactive included). A
 * category marked «خارج المخزون الرئيسي» keeps its warehouses out of the main stock lists and reports unless named. The
 * code is the server's; the seeded «عام» can't be deactivated. Read `Warehouses.View`, every write `Warehouses.Update`.
 */
@Component({
  selector: 'app-warehouse-categories-tab',
  imports: [AmsButton, AmsCard, AmsField, AmsOrderCell, AmsPill, AmsQuickCreate],
  template: `
    <div class="pagehead">
      <div>
        <h1>فئات المخازن</h1>
        <p>لكل مخزن فئة. الفئة «خارج المخزون الرئيسي» لا تظهر مخازنها في أرصدة المخزون الرئيسي وتقاريره إلا عند اختيارها.</p>
      </div>
      @if (canEdit()) {
        <div class="pagehead__actions">
          <ams-button variant="primary" data-testid="wcat-new" (click)="openForm(null)">فئة جديدة</ams-button>
        </div>
      }
    </div>

    <ams-card>
      @if (res.isLoading() && !res.hasValue()) {
        <p class="note">جارٍ التحميل…</p>
      } @else if (res.error()) {
        <p class="note" role="alert">
          تعذّر تحميل الفئات.
          <ams-button size="sm" (click)="res.reload()">إعادة المحاولة</ams-button>
        </p>
      } @else {
        <div class="rows">
          @for (c of rows(); track c.id; let i = $index) {
            <div class="row" data-testid="wcat-row">
              <ams-order-cell
                [order]="c.sortOrder"
                [index]="i"
                [count]="rows().length"
                [canEdit]="canEdit()"
                [busy]="reordering()"
                (moved)="move(i, $event)"
              />
              <div class="main">
                <b>{{ c.nameAr }}</b>
                <span class="code" dir="ltr">{{ c.code || '—' }}</span>
                @if (c.notes) {
                  <span class="notes">{{ c.notes }}</span>
                }
              </div>
              <div class="end">
                <span class="count">{{ c.warehouseCount }} مخزن</span>
                @if (c.outsideMainStock) {
                  <ams-pill variant="warning">خارج المخزون الرئيسي</ams-pill>
                }
                @if (c.isGeneral) {
                  <ams-pill variant="info">الفئة العامة</ams-pill>
                }
                <ams-pill [variant]="c.isActive ? 'success' : 'archived'">{{ c.isActive ? 'نشطة' : 'غير نشطة' }}</ams-pill>
                @if (canEdit()) {
                  <ams-button variant="ghost" size="sm" (click)="openForm(c)">تعديل</ams-button>
                  @if (!c.isGeneral) {
                    <ams-button variant="ghost" size="sm" [disabled]="busyId() === c.id" (click)="toggle(c)">
                      {{ c.isActive ? 'إلغاء التفعيل' : 'تفعيل' }}
                    </ams-button>
                  }
                }
              </div>
            </div>
          } @empty {
            <p class="note">لا توجد فئات.</p>
          }
        </div>
      }
    </ams-card>

    <ams-quick-create
      [title]="editing() ? 'تعديل الفئة' : 'فئة جديدة'"
      saveLabel="حفظ"
      [showMore]="false"
      [(open)]="formOpen"
      [busy]="saving()"
      testId="wcat-form"
      (saved)="save()"
    >
      <ams-field label="اسم الفئة" [value]="name()" (valueChange)="name.set($any($event) ?? '')" />
      <label class="check">
        <input type="checkbox" [checked]="outside()" (change)="outside.set($any($event.target).checked)" />
        خارج المخزون الرئيسي
      </label>
      <ams-field kind="textarea" label="ملاحظات" [value]="notes()" (valueChange)="notes.set($any($event) ?? '')" />
      @if (formError(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-quick-create>
  `,
  styles: `
    .rows { display: grid; gap: 8px; }
    .row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 0; border-bottom: 1px solid var(--border); }
    .row:last-child { border-bottom: 0; }
    .main { display: flex; flex-direction: column; gap: 2px; flex: 1 1 200px; min-width: 0; }
    .code, .notes, .count, .note { color: var(--text-2); font-size: 13px; }
    .end { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .check { display: flex; align-items: center; gap: 8px; margin: 12px 0; }
    .inline-error { color: var(--danger); margin: 8px 0 0; }
  `,
})
export class WarehouseCategoriesTab {
  private readonly api = inject(WarehousesApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  protected readonly canEdit = computed(() => this.permissions.has(InventoryPermissions.Warehouses.Update));

  protected readonly res = safeRxResource({ stream: () => this.api.categories(true) });
  protected readonly rows = computed<readonly WarehouseCategorySummary[]>(() =>
    [...(this.res.value() ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.nameAr.localeCompare(b.nameAr, 'ar')),
  );

  protected readonly formOpen = signal(false);
  protected readonly editing = signal<WarehouseCategorySummary | null>(null);
  protected readonly name = signal('');
  protected readonly outside = signal(false);
  protected readonly notes = signal('');
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly busyId = signal<string | null>(null);
  protected readonly reordering = signal(false);

  protected openForm(c: WarehouseCategorySummary | null): void {
    this.editing.set(c);
    this.name.set(c?.nameAr ?? '');
    this.outside.set(c?.outsideMainStock ?? false);
    this.notes.set(c?.notes ?? '');
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected async save(): Promise<void> {
    const nameAr = this.name().trim();
    if (!nameAr) {
      this.formError.set('اسم الفئة مطلوب.');
      return;
    }
    const input = { nameAr, outsideMainStock: this.outside(), notes: this.notes().trim() || null };
    const c = this.editing();
    this.saving.set(true);
    this.formError.set(null);
    try {
      if (c) await firstValueFrom(this.api.updateCategory(c.id, input));
      else await firstValueFrom(this.api.createCategory(input));
      this.toast.show(c ? 'حُفظت الفئة.' : 'أُضيفت الفئة.', 'success');
      this.formOpen.set(false);
      this.res.reload();
    } catch (e) {
      this.formError.set(this.text(e));
    } finally {
      this.saving.set(false);
    }
  }

  protected async toggle(c: WarehouseCategorySummary): Promise<void> {
    this.busyId.set(c.id);
    try {
      await firstValueFrom(this.api.setCategoryActive(c.id, !c.isActive));
      this.res.reload();
    } catch (e) {
      this.toast.show(this.text(e), 'danger');
    } finally {
      this.busyId.set(null);
    }
  }

  protected async move(index: number, delta: -1 | 1): Promise<void> {
    const body = swapOrders(this.rows(), index, delta);
    if (!body) return;
    this.reordering.set(true);
    try {
      await firstValueFrom(this.api.reorderCategories(body));
      this.res.reload();
    } catch (e) {
      this.toast.show(this.text(e), 'danger');
    } finally {
      this.reordering.set(false);
    }
  }

  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.';
  }
}
