import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ItemDetail, ResolvableUom, UomConversionTest } from '@data/inventory/models/item.model';
import { UomsApiService } from '@data/inventory/uoms-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsConversionPair } from '@ui/conversion-pair/conversion-pair';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { countAr } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { ItemAttributesDialog } from '../edit/item-attributes-dialog';
import { ItemForm } from '../edit/item-form';
import { ItemUnitDialog } from '../edit/item-unit-dialog';
import { ITEM_KIND_LABELS, UOM_SOURCE_LABELS } from '../item-rules';

/**
 * «البيانات» of an item: its data, attributes, units and «حد الطلب» of each warehouse, only read here. Each part has the button of the side
 * window that changes it (association_docs#236), by its own permission. «جرّب التحويل» changes nothing.
 */
@Component({
  selector: 'app-item-data',
  imports: [AmsButton, AmsConfirmDialog, AmsConversionPair, AmsField, AmsLoadError, AmsLoading, ItemAttributesDialog, ItemForm, ItemUnitDialog],
  template: `
    @let it = detail().item;
    <section data-testid="item-data">
      <div class="head">
        <h2 class="section-h">البيانات</h2>
        @if (canEdit()) {
          <ams-button data-testid="item-edit" (click)="editing.set(true)">تعديل</ams-button>
        }
      </div>
      <dl class="values">
        <dt>القسم</dt>
        <dd>{{ reference.categoryPath(it.itemGroupId) }}</dd>
        <dt>وحدة المخزون</dt>
        <dd>{{ unitName(it.stockUomId) }}</dd>
        <dt>الوصف</dt>
        <dd>{{ it.description || '—' }}</dd>
        <dt>النوع</dt>
        <dd>{{ kindLabels[it.kind] }}</dd>
        @if (it.isLendable && it.defaultLoanDays) {
          <dt>مدة الإعارة المعتادة</dt>
          <dd>{{ days(it.defaultLoanDays) }}</dd>
        }
        @for (v of detail().variantValues; track v.attributeId) {
          <dt>{{ v.attributeNameAr }}</dt>
          <dd>{{ v.value }}</dd>
        }
      </dl>
    </section>

    @if (it.kind !== 'Variant') {
      <section data-testid="item-attributes">
        <div class="head">
          <h2 class="section-h">السمات</h2>
          @if (canEdit()) {
            <ams-button data-testid="item-attributes-edit" (click)="picking.set(true)">تعديل السمات</ams-button>
          }
        </div>
        @if (detail().templateAttributes.length) {
          <ul class="list">
            @for (a of detail().templateAttributes; track a.attributeId) {
              <li>{{ a.nameAr }}{{ a.isUnit ? ' (وحدة قياس)' : '' }}</li>
            }
          </ul>
        } @else {
          <p class="muted">لا سمات على هذا الصنف.</p>
        }
      </section>
    }

    <section data-testid="item-uoms">
      <div class="head">
        <h2 class="section-h">الوحدات المسموحة في المستندات</h2>
        @if (canEdit()) {
          <ams-button data-testid="item-unit-add" (click)="addingUnit.set(true)">إضافة وحدة</ams-button>
        }
      </div>
      <ul class="list">
        @for (u of detail().uoms; track u.uomId) {
          <li>
            <ams-conversion-pair [fromName]="u.nameAr" [toQty]="u.factor" [toName]="unitName(it.stockUomId)" [format]="number" />
            <span class="actions">
              <span class="muted">{{ sourceLabels[u.source] }}</span>
              @if (u.source === 'Item' && canEdit()) {
                <ams-button variant="ghost" [disabled]="busy()" (click)="askRemove(u)">إزالة</ams-button>
              }
            </span>
          </li>
        }
      </ul>
      @if (uomError(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </section>

    <section data-testid="item-uom-test">
      <h2 class="section-h">جرّب التحويل</h2>
      <div class="fields">
        <ams-field label="الوحدة" kind="select" [options]="testUnits()" [value]="testUomId()" (valueChange)="testUomId.set($event ?? '')" />
        <ams-field label="الكمية" kind="number" [step]="0.001" [minValue]="0" [value]="testQty()" (valueChange)="testQty.set($event)" />
        <div class="actions"><ams-button [disabled]="!testUomId()" (click)="runTest()">احسب</ams-button></div>
      </div>
      @if (testResult(); as r) {
        <div data-testid="item-uom-test-result">
          <ams-conversion-pair [fromQty]="r.qty ?? 1" [fromName]="unitName(r.uomId)" [toQty]="r.stockQty ?? r.factor" [toName]="unitName(r.stockUomId)" [format]="number" />
        </div>
      }
      @if (testError(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </section>

    <section data-testid="item-reorder">
      <div class="head">
        <h2 class="section-h">حد الطلب</h2>
        @if (canSetLevels()) {
          <ams-button data-testid="item-levels-edit" (click)="levelsAsked.emit()">تحديد حد الطلب</ams-button>
        }
      </div>
      @if (levelsRes.error()) {
        <ams-load-error message="تعذّر تحميل حد الطلب." [compact]="true" (retried)="levelsRes.reload()" />
      } @else if (!levelsRes.hasValue()) {
        <ams-loading [compact]="true" />
      } @else {
        <dl class="values">
          @for (r of levelRows(); track r.warehouseId) {
            <dt>{{ r.name }}</dt>
            <dd>{{ r.minQty ? number(r.minQty) + ' ' + unitName(it.stockUomId) : '—' }}</dd>
          } @empty {
            <dt>لا توجد مخازن نشطة.</dt>
          }
        </dl>
      }
    </section>

    @if (canEdit()) {
      <app-item-form [(open)]="editing" [item]="detail()" (changed)="changed.emit()" />
      <app-item-attributes-dialog [(open)]="picking" [detail]="detail()" (changed)="changed.emit()" />
      <app-item-unit-dialog [(open)]="addingUnit" [detail]="detail()" (changed)="changed.emit()" />
      <ams-confirm-dialog [(open)]="removeOpen" title="إزالة وحدة من الصنف" [description]="removeText()" confirmLabel="إزالة" cancelLabel="رجوع" [busy]="busy()" (confirmed)="removeUom()" />
    }
  `,
  styleUrl: './item-parts.scss',
})
export class ItemData {
  private readonly api = inject(ItemsApiService);
  private readonly uomsApi = inject(UomsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly reference = inject(ReferenceStore);

  readonly detail = input.required<ItemDetail>();
  /** Changes when something was done to the item: its levels are read again. */
  readonly version = input(0);
  /** Something was tried: the item is read again. */
  readonly changed = output<void>();
  /** «حد الطلب» is to be set. */
  readonly levelsAsked = output<void>();

  protected readonly number = number;
  protected readonly kindLabels = ITEM_KIND_LABELS;
  protected readonly sourceLabels = UOM_SOURCE_LABELS;
  protected readonly days = (n: number): string => countAr(n, 'يوم واحد', 'يومان', 'أيام', 'يومًا');
  protected readonly canEdit = computed(() => this.permissions.has(InventoryPermissions.Products.Update));
  protected readonly canSetLevels = computed(() => this.permissions.has(InventoryPermissions.Products.SetStockLevel));
  private readonly id = computed(() => this.detail().item.id);

  // The windows that change it.
  protected readonly editing = signal(false);
  protected readonly picking = signal(false);
  protected readonly addingUnit = signal(false);
  protected readonly removeOpen = signal(false);

  constructor() {
    // Another item: no window, answer or refusal of the one before follows it.
    effect(() => {
      this.id();
      for (const open of [this.editing, this.picking, this.addingUnit, this.removeOpen]) open.set(false);
      this.testResult.set(null);
      this.testError.set(null);
      this.uomError.set(null);
    });
  }

  protected unitName(id: string | null | undefined): string {
    return id ? (this.reference.units().get(id)?.nameAr ?? '—') : '—';
  }
  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر الحفظ.';
  }

  // ─── the units ───────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly busy = signal(false);
  protected readonly uomError = signal<string | null>(null);
  private readonly removing = signal<ResolvableUom | null>(null);
  protected readonly removeText = computed(() => {
    const u = this.removing();
    return u ? `لن تُستخدم «${u.nameAr}» بهذا المقدار في مستند جديد لهذا الصنف. المستندات السابقة لا تتغير.` : '';
  });
  protected askRemove(u: ResolvableUom): void {
    this.removing.set(u);
    this.uomError.set(null);
    this.removeOpen.set(true);
  }
  protected async removeUom(): Promise<void> {
    const u = this.removing();
    if (!u) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.removeUom(this.id(), u.uomId));
      this.toast.show('أُزيلت الوحدة من الصنف.', 'success');
    } catch (e) {
      this.uomError.set(this.text(e));
    } finally {
      this.busy.set(false);
      this.removeOpen.set(false);
      this.changed.emit();
    }
  }

  protected readonly testUomId = signal('');
  protected readonly testQty = signal<number | null>(1);
  protected readonly testResult = signal<UomConversionTest | null>(null);
  protected readonly testError = signal<string | null>(null);
  protected readonly testUnits = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'اختر وحدة' },
    ...[...this.reference.activeUnits().values()].map((u) => ({ value: u.id, label: u.nameAr })),
  ]);
  protected async runTest(): Promise<void> {
    this.testError.set(null);
    this.testResult.set(null);
    try {
      this.testResult.set(await firstValueFrom(this.uomsApi.test(this.id(), this.testUomId(), this.testQty() ?? undefined)));
    } catch (e) {
      this.testError.set(this.text(e));
    }
  }

  // ─── «حد الطلب» ──────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly levelsRes = safeRxResource({ params: () => ({ id: this.id(), version: this.version() }), stream: ({ params }) => this.api.reorderLevels(params.id) });
  protected readonly levelRows = computed(() => {
    const saved = new Map((this.levelsRes.value() ?? []).map((l) => [l.warehouseId, l.minQty]));
    return [...new Set([...this.reference.activeWarehouses().keys(), ...saved.keys()])].map((id) => ({
      warehouseId: id, name: this.reference.warehouses().get(id)?.nameAr ?? '—', minQty: saved.get(id) ?? 0,
    }));
  });
}
