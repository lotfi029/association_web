import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, output, signal } from '@angular/core';
import { firstValueFrom, from } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number as formatNumber } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { LendingApiService } from '@data/inventory/lending-api.service';
import type { LendableUnitSummary } from '@data/inventory/models/lending.model';
import { StockReportsApiService } from '@data/inventory/stock-reports-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsCheckList, type CheckListOption } from '@ui/check-list/check-list';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { isolate } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { pageThrough } from '@util/page-through';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { DISPOSAL_OPTIONS, firstWarehouse, ownWarehouses, RETIREMENT_REASON_OPTIONS } from './lending-shared';

/** The most lines the API takes in one request. */
const MOST = 100;

/** An ordinary item (the blankets) that goes out by its quantity. */
interface QuantityLine {
  readonly item: string;
  readonly quantity: string;
}

/**
 * «طلب تكهين جديد» (association_docs#245), from the list and from a device: devices of one warehouse that are free or in maintenance, and why.
 * `Inventory.Retirement.Request`; the gate is the caller's button. `created` says the request's id.
 */
@Component({
  selector: 'app-retirement-create',
  imports: [AmsButton, AmsCheckList, AmsField, AmsFileDrop, AmsLoadError, AmsLoading, AmsQuickCreate],
  template: `
    <ams-quick-create [(open)]="open" [(detailed)]="detailed" title="طلب تكهين جديد" formKey="retirement" testId="rtr-create" saveLabel="تقديم الطلب" [busy]="busy()" [dirty]="dirty()" (saved)="save()">
      <div class="grid">
        <ams-field label="المخزن" kind="select" [options]="warehouses()" [value]="warehouse()" (valueChange)="changeWarehouse($event ?? '')" />
        <ams-field label="السبب" kind="select" [options]="reasons" [value]="reason()" (valueChange)="reason.set($event || 'Damaged')" />
        <ams-field class="wide" label="التفاصيل" kind="textarea" [value]="details()" (valueChange)="details.set($event ?? '')" />
      </div>
      @if (devices.hasValue()) {
        <ams-check-list label="الأجهزة" [options]="options()" [max]="most" [atOnce]="20" emptyText="لا أجهزة متاحة أو في الصيانة في هذا المخزن." [value]="picked()" (valueChange)="picked.set($event)" data-testid="rtr-units" />
      } @else if (devices.error()) {
        <ams-load-error message="تعذّر تحميل الأجهزة." (retried)="devices.reload()" />
      } @else if (devices.isLoading()) {
        <ams-loading />
      }
      @if (error(); as said) {
        <p class="refusal" role="alert">{{ said }}</p>
      }
      <div qcDetails class="grid">
        <ams-field label="طريقة التصرف (اختياري)" kind="select" emptyLabel="بلا تحديد" [optional]="true" [options]="disposals" [value]="disposal()" (valueChange)="disposal.set($event ?? '')" />
      </div>
      @if (mayReadStock()) {
        <section qcDetails class="lines" aria-label="أصناف عادية بالكمية" data-testid="rtr-lines-new">
          <h3>أصناف عادية بالكمية</h3>
          @for (l of lines(); track $index; let i = $index) {
            <div class="grid line">
              <ams-field label="الصنف" kind="select" emptyLabel="اختر الصنف" [options]="stock()" [value]="l.item" (valueChange)="setLine(i, { item: $event ?? '' })" />
              <ams-field label="الكمية" kind="number" [value]="l.quantity" (valueChange)="setLine(i, { quantity: $event ?? '' })" />
              <div><ams-button variant="ghost" [aria-label]="'حذف الصنف ' + (i + 1)" (click)="removeLine(i)">حذف</ams-button></div>
            </div>
          }
          @if (balances.error()) {
            <ams-load-error message="تعذّر تحميل أرصدة المخزن." [compact]="true" (retried)="balances.reload()" />
          } @else {
            <div><ams-button (click)="addLine()" data-testid="rtr-add-line">إضافة صنف بالكمية</ams-button></div>
          }
        </section>
      }
      <div qcDetails class="grid">
        <ams-file-drop label="صورة (اختياري)" (fileSelected)="photo.set($event)" (cleared)="photo.set(null)" />
        <ams-file-drop label="محضر (اختياري)" (fileSelected)="minutes.set($event)" (cleared)="minutes.set(null)" />
      </div>
    </ams-quick-create>
  `,
  styles: `
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr)); gap: var(--s3); }
    .lines { display: grid; gap: var(--s3); min-width: 0; }
    .lines h3 { margin: 0; color: var(--heading); font-size: var(--fs-body); font-weight: 700; }
    .line { align-items: end; }
    .wide { grid-column: 1 / -1; }
    .refusal { margin: 0; color: var(--danger); }
  `,
})
export class RetirementCreate {
  private readonly api = inject(LendingApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly scope = inject(ScopeStore);
  private readonly reference = inject(ReferenceStore);
  private readonly stockReports = inject(StockReportsApiService);

  readonly created = output<string>();

  protected readonly most = MOST;
  protected readonly reasons = RETIREMENT_REASON_OPTIONS;
  protected readonly disposals = DISPOSAL_OPTIONS;
  protected readonly warehouses = ownWarehouses();
  protected readonly open = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  // ─── what is chosen ───────────────────────────────────────────────────────────────────────
  protected readonly warehouse = signal('');
  protected readonly reason = signal('Damaged');
  protected readonly details = signal('');
  protected readonly disposal = signal('');
  protected readonly picked = signal<readonly string[]>([]);
  /** The device it was opened from. */
  private readonly first = signal<string | null>(null);
  protected readonly lines = signal<readonly QuantityLine[]>([]);
  protected readonly photo = signal<File | null>(null);
  protected readonly minutes = signal<File | null>(null);
  protected readonly dirty = computed(() => !!this.details() || !!this.disposal() || this.lines().length > 0 || !!this.photo() || !!this.minutes() || this.picked().some((id) => id !== this.first()));

  /** Every device of the warehouse that may be asked for, not a page of them. */
  protected readonly devices = safeRxResource({
    params: () => (this.open() && this.warehouse() && this.permissions.has(InventoryPermissions.Lending.View) ? this.warehouse() : undefined),
    stream: ({ params: warehouseId }) => from(this.read(warehouseId)),
  });
  private async read(warehouseId: string): Promise<readonly LendableUnitSummary[]> {
    const all = (status: string) =>
      pageThrough((page, pageSize) => firstValueFrom(this.api.units({ warehouseId, status, page, pageSize })), { firstPage: 0 });
    const [free, repair] = await Promise.all([all('Available'), all('UnderMaintenance')]);
    return [...free.items, ...repair.items];
  }
  protected readonly options = computed<readonly CheckListOption[]>(() =>
    (this.devices.value() ?? []).map((u) => ({
      value: u.id,
      label: u.productNameAr,
      // The number first: at the start of the line it is never broken in two.
      note: `${isolate(u.unitNumber)} · ${enumLabel('unitCondition', u.condition)}`,
      mark: u.status === 'UnderMaintenance' ? enumLabel('unitStatus', u.status) : undefined,
    })),
  );

  // ─── ordinary items, by quantity ──────────────────────────────────────────────────────────
  protected readonly detailed = signal(false);
  /** The two permissions the balances are read with; without either, no item is offered. */
  protected readonly mayReadStock = computed(() => this.permissions.has(InventoryPermissions.Reports.View) || this.permissions.has(InventoryPermissions.Stock.View));
  /** What the warehouse has of each item; read when «المزيد من التفاصيل» is opened. */
  protected readonly balances = safeRxResource({
    params: () => (this.open() && this.detailed() && this.mayReadStock() && this.warehouse() ? this.warehouse() : undefined),
    stream: ({ params: warehouseId }) =>
      from(
        pageThrough(
          async (page, pageSize) => {
            const r = await firstValueFrom(this.stockReports.balance({ warehouseId, groupBy: 'item', page, pageSize }));
            return { items: r.rows, totalCount: r.totalCount };
          },
          { firstPage: 0 },
        ),
      ),
  });
  private readonly inStock = computed(() => (this.balances.hasValue() ? (this.balances.value()?.items ?? []) : []).filter((r) => r.qty > 0));
  /** A device goes out by itself, never by quantity; an item that is not known yet is not offered (it might be lent). */
  protected readonly stock = computed<readonly FieldOption[]>(() => {
    const items = this.reference.items();
    return this.inStock()
      .filter((r) => items.get(r.id)?.isLendable === false)
      .map((r) => ({ value: r.id, label: `${r.nameAr} (الرصيد ${formatNumber(r.qty)})` }));
  });
  protected addLine(): void {
    this.lines.update((all) => [...all, { item: '', quantity: '1' }]);
  }
  protected setLine(index: number, patch: Partial<QuantityLine>): void {
    this.lines.update((all) => all.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  }
  protected removeLine(index: number): void {
    this.lines.update((all) => all.filter((_, i) => i !== index));
  }

  constructor() {
    effect(() => {
      const ids = this.inStock().map((r) => r.id);
      if (ids.length) this.reference.resolveItems([...new Set(ids)]);
    });
  }

  /** What stops the request before it is sent. */
  private problem(): string | null {
    if (!this.picked().length && !this.lines().length) return 'اختر جهازًا واحدًا على الأقل.';
    const asked = new Map<string, number>();
    for (const l of this.lines()) {
      const quantity = Number(l.quantity);
      if (!l.item) return 'اختر الصنف لكل كمية.';
      if (!(quantity > 0)) return 'الكمية يجب أن تكون أكبر من صفر.';
      asked.set(l.item, (asked.get(l.item) ?? 0) + quantity);
    }
    const over = [...asked].some(([item, quantity]) => quantity > (this.inStock().find((r) => r.id === item)?.qty ?? 0));
    return over ? 'الكمية أكبر من رصيد الصنف في المخزن.' : null;
  }

  /** Opens the form; from a device it starts with that one chosen, in its warehouse. */
  start(device?: LendableUnitSummary): void {
    this.warehouse.set(device?.warehouseId ?? firstWarehouse(this.warehouses(), this.scope.selectedWarehouseId()));
    this.first.set(device?.id ?? null);
    this.picked.set(device ? [device.id] : []);
    this.reason.set('Damaged');
    this.details.set('');
    this.disposal.set('');
    this.lines.set([]);
    this.photo.set(null);
    this.minutes.set(null);
    this.error.set(null);
    this.open.set(true);
  }

  /** The devices of a request are of one warehouse. */
  protected changeWarehouse(id: string): void {
    if (id === this.warehouse()) return;
    this.warehouse.set(id);
    this.picked.set([]);
    this.lines.set([]);
  }

  /** The files go up once the request is there. One that fails is said, and leaves the request made. */
  private async upload(id: string): Promise<void> {
    for (const [file, kind] of [[this.photo(), 'Photo'], [this.minutes(), 'Other']] as const) {
      if (!file) continue;
      try {
        await firstValueFrom(this.api.uploadRetirementFile(id, file, kind));
      } catch (e) {
        this.errors.toastFor(e as HttpErrorResponse);
      }
    }
  }

  protected async save(): Promise<void> {
    if (this.busy()) return;
    const problem = this.problem();
    this.error.set(problem);
    if (problem) return;
    this.busy.set(true);
    try {
      const made = await firstValueFrom(
        this.api.requestRetirement({
          warehouseId: this.warehouse(), reason: this.reason(), details: this.details().trim() || null, disposalMethod: this.disposal() || null, unitIds: this.picked(),
          lines: this.lines().map((l) => ({ productId: l.item, quantity: Number(l.quantity) })),
        }),
      );
      await this.upload(made.id);
      this.toast.show('قُدِّم طلب التكهين', 'success');
      this.open.set(false);
      this.created.emit(made.id);
    } catch (e) {
      this.error.set(this.errors.refusalFor(e as HttpErrorResponse));
    } finally {
      this.busy.set(false);
    }
  }
}
