import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import type { WarehouseCategorySummary } from '@data/inventory/models/inventory.model';
import { WarehousesApiService } from '@data/inventory/warehouses-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsOrderCell, swapOrders } from '@ui/order-cell/order-cell';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { checkedOf } from '@util/dom';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'الفئة', stackRole: 'main' },
  { key: 'order', label: 'الترتيب', numeric: true },
  { key: 'warehouses', label: 'المخازن', numeric: true },
  { key: 'kind', label: 'النوع' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];
const ACTIONS: TableColumn = { key: 'actions', label: 'إجراءات', stackRole: 'action' };

/**
 * PNK: «الفئات» in the inventory's «الإعدادات» — warehouse categories (`/api/inventory/warehouse-categories`, inactive included). A
 * category marked «خارج المخزون الرئيسي» keeps its warehouses out of the main stock lists and reports unless named. The
 * code is the server's; the seeded «عام» can't be deactivated. Read `Warehouses.View`, every write `Warehouses.Update`.
 */
@Component({
  selector: 'app-warehouse-categories-tab',
  imports: [AmsButton, AmsCellTemplateDirective, AmsField, AmsLeaveConfirm, AmsListFrame, AmsOrderCell, AmsPageFrame, AmsPill, AmsQuickCreate, AmsTable],
  template: `
    <ams-page-frame>
      <ams-list-frame
        heading="فئات المخازن"
        testId="wcat"
        [loading]="res.isLoading()"
        [failed]="!!res.error()"
        [rowCount]="rows().length"
        errorMessage="تعذّر تحميل الفئات."
        emptyTitle="لا توجد فئات."
        (retried)="res.reload()"
      >
        <span listSummary>لكل مخزن فئة. الفئة «خارج المخزون الرئيسي» لا تظهر مخازنها في أرصدة المخزون الرئيسي وتقاريره إلا عند اختيارها.</span>
        @if (canEdit()) {
          <ams-button listCreate variant="primary" data-testid="wcat-new" (click)="openForm(null)">فئة جديدة</ams-button>
        }
        <ams-table label="فئات المخازن" [asList]="true" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="columns()" [rows]="rows()" [rowId]="rowId" [cellText]="cellText">
          <ng-template amsCellTemplate="name" let-c>
            <span class="ams-row__name" [title]="c.nameAr">{{ c.nameAr }}</span>
            <span class="ams-row__sub" [title]="c.notes ?? ''"><bdi dir="ltr">{{ c.code || '—' }}</bdi>{{ c.notes ? ' · ' + c.notes : '' }}</span>
          </ng-template>
          <ng-template amsCellTemplate="status" let-c>
            <ams-pill [variant]="c.isActive ? 'success' : 'archived'">{{ c.isActive ? 'نشطة' : 'غير نشطة' }}</ams-pill>
          </ng-template>
          <ng-template amsCellTemplate="actions" let-c>
            <ams-order-cell [showOrder]="false" [order]="c.sortOrder" [index]="rows().indexOf(c)" [count]="rows().length" [canEdit]="true" [busy]="reordering()" (moved)="move(rows().indexOf(c), $event)" />
            <ams-button variant="ghost" size="sm" (click)="openForm(c)">تعديل</ams-button>
            @if (!c.isGeneral) {
              <ams-button variant="ghost" size="sm" [disabled]="busyId() === c.id" (click)="toggle(c)">{{ c.isActive ? 'إلغاء التفعيل' : 'تفعيل' }}</ams-button>
            }
          </ng-template>
        </ams-table>
      </ams-list-frame>
    </ams-page-frame>

    <ams-quick-create
      [title]="editing() ? 'تعديل الفئة' : 'فئة جديدة'"
      saveLabel="حفظ"
      [showMore]="false"
      [(open)]="formOpen"
      [busy]="saving()"
      [dirty]="typed()"
      testId="wcat-form"
      (saved)="save()"
    >
      <div class="form">
        <ams-field label="اسم الفئة" [value]="name()" (valueChange)="name.set($event ?? '')" />
        <label class="check">
          <input type="checkbox" [checked]="outside()" (change)="outside.set(checkedOf($event))" />
          خارج المخزون الرئيسي
        </label>
        <ams-field kind="textarea" label="ملاحظات" [value]="notes()" (valueChange)="notes.set($event ?? '')" />
      </div>
      @if (formError(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </ams-quick-create>
    <ams-leave-confirm />
  `,
  styleUrl: '../../settings/_section.scss',
})
export class WarehouseCategoriesTab implements AsksBeforeLeaving {
  private readonly api = inject(WarehousesApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  protected readonly checkedOf = checkedOf;
  protected readonly canEdit = computed(() => this.permissions.has(InventoryPermissions.Warehouses.Update));
  protected readonly columns = computed(() => (this.canEdit() ? [...COLUMNS, ACTIONS] : COLUMNS));

  protected readonly res = safeRxResource({ stream: () => this.api.categories(true) });
  protected readonly rows = computed<readonly WarehouseCategorySummary[]>(() =>
    [...(this.res.value() ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.nameAr.localeCompare(b.nameAr, 'ar')),
  );
  protected readonly rowId = (c: WarehouseCategorySummary): string => c.id;
  protected readonly cellText = (c: WarehouseCategorySummary, key: string): string => {
    switch (key) {
      case 'order':
        return String(c.sortOrder);
      case 'warehouses':
        return number(c.warehouseCount);
      case 'kind':
        return [c.isGeneral ? 'الفئة العامة' : '', c.outsideMainStock ? 'خارج المخزون الرئيسي' : ''].filter(Boolean).join('، ') || '—';
      default:
        return c.nameAr;
    }
  };

  protected readonly formOpen = signal(false);
  protected readonly editing = signal<WarehouseCategorySummary | null>(null);
  protected readonly name = signal('');
  protected readonly outside = signal(false);
  protected readonly notes = signal('');
  protected readonly typed = computed(() => {
    const c = this.editing();
    return this.name() !== (c?.nameAr ?? '') || this.outside() !== (c?.outsideMainStock ?? false) || this.notes() !== (c?.notes ?? '');
  });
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

  private readonly leave = viewChild.required(AmsLeaveConfirm);

  /** The route's `leaveGuard` asks here, about the open window. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.saving(), changed: this.formOpen() && this.typed() });
  }

  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'حدث خطأ.';
  }
}
