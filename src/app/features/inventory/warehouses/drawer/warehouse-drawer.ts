import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, InventoryPermissions } from '@core/permissions/permissions';
import { WarehousesApiService } from '@data/inventory/warehouses-api.service';
import type { UpdateWarehouseRequest, WarehouseKeeperItem, WarehouseSummary, WarehouseType } from '@data/inventory/models/inventory.model';
import type { EmployeeLookupItem } from '@data/reference/models/reference.model';
import { ReferenceLookupsApiService } from '@data/reference/services/reference-lookups-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsDate } from '@ui/date/date';
import { safeHttpResource } from '@util/safe-resource';

const INFO_TAB: DrawerTab = { id: 'info', label: 'البيانات' };
const KEEPERS_TAB: DrawerTab = { id: 'keepers', label: 'أمناء المخزن' };

const WAREHOUSE_TYPE_LABELS: Record<WarehouseType, string> = {
  Main: 'رئيسي',
  Branch: 'فرع',
  ColdStorage: 'تبريد',
  Other: 'أخرى',
};

const WAREHOUSE_TYPE_OPTIONS: readonly FieldOption[] = (Object.keys(WAREHOUSE_TYPE_LABELS) as WarehouseType[]).map((value) => ({
  value,
  label: WAREHOUSE_TYPE_LABELS[value],
}));

interface InfoFormModel {
  code: string;
  nameAr: string;
  /** Never shown (Arabic-only, KS-W1 W1) — resent unchanged so an edit keeps the stored value (D8). */
  warehouseType: WarehouseType;
  /** W4 (KS-W1 W2): '' = a main warehouse. Locked server-side once the store holds stock or an open document. */
  kitchenId: string;
  /** KPW-9: '' = keep the current fund. */
  fundId: string;
  address: string;
  notes: string;
}

/** M1 — the warehouse drawer (prototype `vWhs`'s row detail). "أمناء المخزن" is the keeper
 * assign/remove pattern the plan's own exit proof calls out: assign, then remove, a keeper (names
 * shown) and check the staleness notice. */
@Component({
  selector: 'app-warehouse-drawer',
  imports: [AmsDate, AmsButton, AmsDrawer, AmsEntityPicker, AmsField, AmsPill],
  templateUrl: './warehouse-drawer.html',
  styleUrl: './warehouse-drawer.scss',
})
export class WarehouseDrawer {
  private readonly api = inject(WarehousesApiService);
  private readonly scopeStore = inject(ScopeStore);
  private readonly lookups = inject(ReferenceLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly warehouseTypeOptions = WAREHOUSE_TYPE_OPTIONS;

  protected warehouseTypeLabel(type: string): string {
    return WAREHOUSE_TYPE_LABELS[type as WarehouseType] ?? type;
  }

  readonly warehouseId = input.required<string | null>();
  /** The row itself, from the list page's own already-loaded data — see `ProductDrawer`'s own
   * doc comment on its equivalent `product` input for why this isn't a separate fetch. */
  readonly warehouse = input.required<WarehouseSummary | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  /** M9 F8/R13: the "keepers" tab (and the fetch behind it, below) only for a caller who holds
   * `AssignKeeper` — the same permission `GET .../keepers` itself requires server-side, so
   * offering the tab without it just produced a 403 rendered as an empty list. */
  protected readonly tabs = computed<readonly DrawerTab[]>(() =>
    this.permissions.has(InventoryPermissions.Warehouses.AssignKeeper) ? [INFO_TAB, KEEPERS_TAB] : [INFO_TAB],
  );
  protected readonly activeTabId = signal('info');

  protected readonly detail = computed(() => this.warehouse());

  /** W4 (KS-W1 W2): the kitchen a store can be linked to (active kitchens, plus the current link if it's inactive). */
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() => {
    const current = this.detail()?.kitchenId;
    return [
      { value: '', label: 'بلا مطبخ (مخزن رئيسي)' },
      ...[...this.referenceStore.kitchens().values()]
        .filter((k) => k.isActive || k.id === current)
        .map((k) => ({ value: k.id, label: k.nameAr })),
    ];
  });

  /** KPW-9: the funds a warehouse can be paid from - read only by a `Finance.Funds.View` holder while editing; anyone
   * else sees the current fund's name and keeps it. */
  protected readonly canPickFund = computed(() => this.permissions.has(FinancePermissions.Funds.View));
  private readonly funds = safeHttpResource<readonly { id: string; nameAr: string; isActive: boolean }[]>(() =>
    this.editingInfo() && this.canPickFund() ? '/api/finance/funds?includeInactive=true' : undefined,
  );
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => {
    const current = this.detail()?.fundId;
    return (this.funds.value() ?? [])
      .filter((f) => f.isActive || f.id === current)
      .map((f) => ({ value: f.id, label: f.nameAr }));
  });

  protected kitchenName(d: WarehouseSummary): string {
    if (!d.kitchenId) return 'بلا مطبخ (مخزن رئيسي)';
    return d.kitchenNameAr ?? this.referenceStore.kitchens().get(d.kitchenId)?.nameAr ?? '—';
  }

  // ─── info tab ─────────────────────────────────────────────────────────────────────────────
  protected readonly editingInfo = signal(false);
  protected readonly infoForm = signal<InfoFormModel>({ code: '', nameAr: '', warehouseType: 'Main', kitchenId: '', fundId: '', address: '', notes: '' });
  protected readonly savingInfo = signal(false);
  protected readonly infoError = signal<string | null>(null);
  protected readonly togglingActive = signal(false);

  protected startEditInfo(): void {
    const d = this.detail();
    if (!d) return;
    this.infoForm.set({
      code: d.code,
      nameAr: d.nameAr,
      warehouseType: d.warehouseType as WarehouseType,
      kitchenId: d.kitchenId ?? '',
      fundId: d.fundId ?? '',
      address: d.address ?? '',
      notes: d.notes ?? '',
    });
    this.infoError.set(null);
    this.editingInfo.set(true);
  }

  protected updateInfoField<K extends keyof InfoFormModel>(key: K, value: InfoFormModel[K]): void {
    this.infoForm.set({ ...this.infoForm(), [key]: value });
  }

  protected async saveInfo(): Promise<void> {
    const id = this.warehouseId();
    if (!id) return;
    const f = this.infoForm();
    if (!f.nameAr.trim()) {
      this.infoError.set('الاسم مطلوب.');
      return;
    }
    const request: UpdateWarehouseRequest = {
      nameAr: f.nameAr.trim(),
      warehouseType: f.warehouseType,
      kitchenId: f.kitchenId || null,
      fundId: f.fundId || null,
      address: f.address.trim() || null,
      notes: f.notes.trim() || null,
    };
    this.savingInfo.set(true);
    this.infoError.set(null);
    try {
      await firstValueFrom(this.api.update(id, request));
      this.toast.show('تم الحفظ.', 'success');
      this.editingInfo.set(false);
      this.saved.emit();
    } catch (error: unknown) {
      this.infoError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingInfo.set(false);
    }
  }

  protected async toggleActive(): Promise<void> {
    const id = this.warehouseId();
    const d = this.detail();
    if (!id || !d) return;
    this.togglingActive.set(true);
    try {
      await firstValueFrom(this.api.setActive(id, !d.isActive));
      this.toast.show(d.isActive ? 'تم إلغاء تفعيل المخزن.' : 'تم تفعيل المخزن.', 'success');
      this.saved.emit();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingActive.set(false);
    }
  }

  // ─── INV2-S8 (D2): incoming transfers — received in two steps or on submit ─────────────────────
  /** The warehouse read's `requireReceiving`, or the value just saved here (until the list reloads). */
  private readonly receivingChoice = signal<{ readonly id: string; readonly value: boolean } | null>(null);
  protected readonly requireReceivingSet = computed(() => {
    const choice = this.receivingChoice();
    if (choice && choice.id === this.warehouseId()) return choice.value;
    return this.detail()?.requireReceiving ?? null;
  });
  protected readonly savingReceiving = signal(false);

  protected async setRequireReceiving(value: boolean): Promise<void> {
    const id = this.warehouseId();
    if (!id) return;
    this.savingReceiving.set(true);
    try {
      await firstValueFrom(this.api.setRequireReceiving(id, value));
      this.receivingChoice.set({ id, value });
      this.toast.show(value ? 'التحويلات الواردة إلى هذا المخزن تنتظر تأكيد الاستلام.' : 'التحويلات الواردة تُضاف إلى هذا المخزن عند الترحيل مباشرة.', 'success');
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.savingReceiving.set(false);
    }
  }

  // ─── keepers tab ──────────────────────────────────────────────────────────────────────────
  protected readonly keepers = safeHttpResource<readonly WarehouseKeeperItem[]>(() => {
    const id = this.warehouseId();
    const canView = this.permissions.has(InventoryPermissions.Warehouses.AssignKeeper);
    return id && canView && this.activeTabId() === 'keepers' ? `/api/inventory/warehouses/${id}/keepers` : undefined;
  });

  protected readonly candidateOptions = signal<readonly EntityPickerOption[]>([]);
  protected readonly candidateSearching = signal(false);
  protected readonly pickedCandidateId = signal<string | null>(null);
  /** The picked candidate's own display label, so `ams-entity-picker`'s `selectedLabel` input can
   * show it as a "chosen" chip instead of silently leaving the last-typed search text on screen
   * once a value is actually picked (its own `value`/`selectedLabel` are two separate inputs —
   * binding only `value` and never `selectedLabel` looked "picked" internally but showed nothing
   * different visually, confirmed live). */
  protected readonly pickedCandidateLabel = signal<string | null>(null);
  protected readonly assigning = signal(false);
  protected readonly removingEmployeeId = signal<string | null>(null);
  protected readonly keeperError = signal<string | null>(null);

  protected onCandidateSearch(search: string): void {
    this.candidateSearching.set(true);
    firstValueFrom(this.lookups.warehouseKeeperCandidates(search)).then(
      (rows: readonly EmployeeLookupItem[]) => {
        this.candidateOptions.set(rows.map((r) => ({ id: r.id, label: `${r.fullNameAr} (${r.employeeNumber})`, disabled: !r.isActive })));
        this.candidateSearching.set(false);
      },
      () => this.candidateSearching.set(false),
    );
  }

  protected onCandidatePicked(id: string | null): void {
    this.pickedCandidateId.set(id);
    this.pickedCandidateLabel.set(id ? (this.candidateOptions().find((o) => o.id === id)?.label ?? null) : null);
  }

  protected async assignKeeper(): Promise<void> {
    const warehouseId = this.warehouseId();
    const employeeId = this.pickedCandidateId();
    if (!warehouseId || !employeeId) return;
    this.assigning.set(true);
    this.keeperError.set(null);
    try {
      await firstValueFrom(this.api.assignKeeper(warehouseId, employeeId));
      this.toast.show('تم إسناد أمين المخزن.', 'success');
      this.pickedCandidateId.set(null);
      this.pickedCandidateLabel.set(null);
      this.candidateOptions.set([]);
      this.keepers.reload();
      // M9 F17: a keeper assignment can change who this employee's own `ScopeStore` scope
      // includes on their next load — invalidate so a stale scope isn't kept around.
      this.scopeStore.invalidateWarehouseScope();
      this.saved.emit();
    } catch (error: unknown) {
      this.keeperError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.assigning.set(false);
    }
  }

  protected async removeKeeper(employeeId: string): Promise<void> {
    const warehouseId = this.warehouseId();
    if (!warehouseId) return;
    this.removingEmployeeId.set(employeeId);
    this.keeperError.set(null);
    try {
      await firstValueFrom(this.api.removeKeeper(warehouseId, employeeId));
      this.toast.show('تمت إزالة أمين المخزن.', 'success');
      this.keepers.reload();
      this.scopeStore.invalidateWarehouseScope();
      this.saved.emit();
    } catch (error: unknown) {
      this.keeperError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.removingEmployeeId.set(null);
    }
  }

  protected onClose(): void {
    this.activeTabId.set('info');
    this.editingInfo.set(false);
    this.pickedCandidateId.set(null);
    this.pickedCandidateLabel.set(null);
    this.closed.emit();
  }
}
