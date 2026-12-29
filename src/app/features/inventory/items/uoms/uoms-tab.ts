import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number as formatNumber } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import type { UnitOfMeasureSummary, UomConversionItem } from '@data/inventory/models/item.model';
import { UomsApiService } from '@data/inventory/uoms-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsConversionPair } from '@ui/conversion-pair/conversion-pair';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsOrderCell, swapOrders } from '@ui/order-cell/order-cell';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { UomCreateDialog } from './uom-create-dialog';

const UNITS: readonly TableColumn[] = [
  { key: 'name', label: 'الوحدة', stackRole: 'main' },
  { key: 'fractions', label: 'الكسور' },
  { key: 'order', label: 'الترتيب', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];
const CONVERSIONS: readonly TableColumn[] = [
  { key: 'from', label: 'من الوحدة', stackRole: 'main' },
  { key: 'factor', label: 'تساوي' },
  { key: 'to', label: 'إلى الوحدة' },
  { key: 'reverse', label: 'والعكس' },
];
const ACTIONS: TableColumn = { key: 'actions', label: 'إجراءات', stackRole: 'action' };

interface ConversionForm {
  /** null = a new conversion. */
  readonly id: string | null;
  readonly fromUomId: string;
  readonly toUomId: string;
  readonly factor: number | null;
}

/**
 * INV3-W3: «الوحدات والتحويل» — the units (`/api/inventory/uoms`: name, symbol, «تقبل الكسور», active) and the global
 * conversions (`/api/inventory/uom-conversions`: 1 «من» = factor × «إلى»; the reverse is derived by the API, never
 * stored, and a pair is unique in either direction - a duplicate shows the API's own text). An item's own units live on
 * the item page. Gates: read `Units.View`; add `Units.Create`; edit, activate and delete `Units.Update`.
 */
@Component({
  selector: 'app-uoms-tab',
  imports: [
    AmsButton,
    AmsCard,
    AmsCellTemplateDirective,
    AmsConfirmDialog,
    AmsConversionPair,
    AmsDialog,
    AmsField,
    AmsLeaveConfirm,
    AmsListFrame,
    AmsLoadError,
    AmsLoading,
    AmsOrderCell,
    AmsPageFrame,
    AmsPill,
    AmsTable,
    UomCreateDialog,
  ],
  templateUrl: './uoms-tab.html',
  styleUrl: './uoms-tab.scss',
})
export class UomsTab implements AsksBeforeLeaving {
  private readonly api = inject(UomsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly referenceStore = inject(ReferenceStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly P = InventoryPermissions;
  protected readonly formatNumber = formatNumber;
  protected readonly canEdit = computed(() => this.permissions.has(InventoryPermissions.Units.Update));
  protected readonly unitColumns = computed(() => (this.canEdit() ? [...UNITS, ACTIONS] : UNITS));
  protected readonly conversionColumns = computed(() => (this.canEdit() ? [...CONVERSIONS, ACTIONS] : CONVERSIONS));
  protected readonly rowId = (row: { readonly id: string }): string => row.id;
  protected readonly unitText = (u: UnitOfMeasureSummary, key: string): string => {
    if (key === 'order') return String(u.sortOrder ?? '—');
    return key === 'fractions' ? (u.allowsFractions ? 'تقبل الكسور' : 'أعداد صحيحة فقط') : u.nameAr;
  };
  protected readonly reverseText = (c: UomConversionItem): string => `1 ${this.unitName(c.toUomId)} = ${formatNumber(this.reverseFactor(c.factor))} ${this.unitName(c.fromUomId)}`;
  protected readonly conversionText = (c: UomConversionItem): string => this.unitName(c.fromUomId);

  protected readonly unitsRes = safeRxResource({ stream: () => this.api.list(true) });
  protected readonly units = computed<readonly UnitOfMeasureSummary[]>(() => this.unitsRes.value() ?? []);
  private readonly unitById = computed(() => new Map(this.units().map((u) => [u.id, u])));
  protected readonly conversionsRes = safeRxResource({ stream: () => this.api.conversions() });
  protected readonly conversions = computed<readonly UomConversionItem[]>(() => this.conversionsRes.value() ?? []);

  /** «والعكس»: how many «من» one «إلى» is, 4 decimals (the API stores the pair once; the reverse is computed). */
  protected reverseFactor(factor: number): number {
    return factor ? Math.round((1 / factor) * 10000) / 10000 : 0;
  }

  protected unitName(id: string): string {
    return this.unitById().get(id)?.nameAr ?? '—';
  }

  // ─── units ───
  protected readonly unitOpen = signal(false);
  protected readonly editUnit = signal<UnitOfMeasureSummary | null>(null);
  protected readonly togglingId = signal<string | null>(null);

  protected openUnit(u: UnitOfMeasureSummary | null): void {
    this.editUnit.set(u);
    this.unitOpen.set(true);
  }

  protected async toggleActive(unit: UnitOfMeasureSummary): Promise<void> {
    this.togglingId.set(unit.id);
    try {
      await firstValueFrom(this.api.setActive(unit.id, !unit.isActive));
      this.unitsRes.reload();
      this.referenceStore.invalidateUnits();
    } catch (error: unknown) {
      this.toast.show(this.text(error), 'danger');
    } finally {
      this.togglingId.set(null);
    }
  }

  // ─── J (D-7): display order ───
  protected readonly reordering = signal(false);

  /** Swaps the unit with its neighbour through `PUT /uoms/reorder`; the server keeps the order unique (409 shows its text). */
  protected async move(index: number, delta: -1 | 1): Promise<void> {
    const body = swapOrders(this.units(), index, delta);
    if (!body) return;
    this.reordering.set(true);
    try {
      await firstValueFrom(this.api.reorder(body));
      this.unitsRes.reload();
      this.referenceStore.invalidateUnits();
    } catch (error: unknown) {
      this.toast.show(this.text(error), 'danger');
    } finally {
      this.reordering.set(false);
    }
  }

  // ─── conversions ───
  protected readonly convOpen = signal(false);
  protected readonly conv = signal<ConversionForm>({ id: null, fromUomId: '', toUomId: '', factor: null });
  protected readonly convError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly deleting = signal<UomConversionItem | null>(null);
  protected readonly deleteOpen = signal(false);

  protected readonly unitOptions = computed<readonly FieldOption[]>(() =>
    this.units()
      .filter((u) => u.isActive)
      .map((u) => ({ value: u.id, label: u.nameAr })),
  );

  private readonly convAsOpened = signal(this.conv());
  protected readonly convTyped = computed(() => {
    const [now, then] = [this.conv(), this.convAsOpened()];
    return now.fromUomId !== then.fromUomId || now.toUomId !== then.toUomId || now.factor !== then.factor;
  });

  protected openConversion(c: UomConversionItem | null): void {
    this.conv.set(c ? { id: c.id, fromUomId: c.fromUomId, toUomId: c.toUomId, factor: c.factor } : { id: null, fromUomId: '', toUomId: '', factor: null });
    this.convAsOpened.set(this.conv());
    this.convError.set(null);
    this.convOpen.set(true);
  }

  protected patchConv(p: Partial<ConversionForm>): void {
    this.conv.update((c) => ({ ...c, ...p }));
  }

  protected readonly convPreview = computed(() => {
    const c = this.conv();
    if (!c.fromUomId || !c.toUomId || !c.factor) return null;
    return { from: this.unitName(c.fromUomId), to: this.unitName(c.toUomId), factor: c.factor };
  });

  protected async saveConversion(): Promise<void> {
    const c = this.conv();
    if (!c.id && (!c.fromUomId || !c.toUomId)) return this.convError.set('اختر الوحدتين.');
    if (!c.id && c.fromUomId === c.toUomId) return this.convError.set('اختر وحدتين مختلفتين.');
    if (!c.factor || c.factor <= 0) return this.convError.set('معامل التحويل أكبر من صفر.');
    this.saving.set(true);
    this.convError.set(null);
    try {
      if (c.id) await firstValueFrom(this.api.updateConversion(c.id, c.factor));
      else await firstValueFrom(this.api.createConversion(c.fromUomId, c.toUomId, c.factor));
      this.toast.show(c.id ? 'تم حفظ التحويل.' : 'تمت إضافة التحويل.', 'success');
      this.convOpen.set(false);
      this.conversionsRes.reload();
      this.referenceStore.invalidateItems(); // an item's resolvable units read the global conversions
    } catch (error: unknown) {
      this.convError.set(this.text(error));
    } finally {
      this.saving.set(false);
    }
  }

  protected askDelete(c: UomConversionItem): void {
    this.deleting.set(c);
    this.deleteOpen.set(true);
  }

  protected async deleteConversion(): Promise<void> {
    const c = this.deleting();
    if (!c) return;
    this.saving.set(true);
    try {
      await firstValueFrom(this.api.deleteConversion(c.id));
      this.toast.show('حُذف التحويل.', 'success');
      this.conversionsRes.reload();
      this.referenceStore.invalidateItems();
    } catch (error: unknown) {
      this.toast.show(this.text(error), 'danger');
    } finally {
      this.saving.set(false);
      this.deleteOpen.set(false);
    }
  }

  private readonly unitForm = viewChild.required(UomCreateDialog);
  private readonly leave = viewChild.required(AmsLeaveConfirm);

  /** The route's `leaveGuard` asks here, about the open window. */
  mayLeave(): boolean | Promise<boolean> {
    const unit = this.unitForm();
    return this.leave().mayLeave({ saving: this.saving() || unit.saving(), changed: (this.unitOpen() && unit.typed()) || (this.convOpen() && this.convTyped()) });
  }

  protected afterUnitSaved(): void {
    this.unitsRes.reload();
  }

  private text(error: unknown): string {
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
  }
}
