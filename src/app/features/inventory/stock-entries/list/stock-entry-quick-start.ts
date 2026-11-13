import { Component, computed, effect, inject, model, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { PermissionService } from '@core/permissions/permission.service';
import type { StockEntryPurpose, StockEntryType } from '@data/inventory/models/stock-entry.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { enumLabel } from '@util/enum-labels';
import { PURPOSES_BY_TYPE, STOCK_ENTRY_TYPES, TYPE_CARDS, canCreatePurpose, isPickablePurpose } from '../shared/stock-entry-rules';

/** What the window starts with (the «حركة جديدة» item or a `?new=1` link). */
export interface StockEntryStart {
  readonly type: StockEntryType;
  readonly purpose: StockEntryPurpose | null;
}

/**
 * FW (pattern B): «حركة جديدة» opens this window first - the type, the purpose and the warehouse. «متابعة» opens the
 * one stock entry page (`/inventory/stock-entries/new`) with them as its existing query prefills; the page is the only
 * place that saves. The rules are the page's own (`PURPOSES_BY_TYPE`, `canCreatePurpose`).
 */
@Component({
  selector: 'app-stock-entry-quick-start',
  imports: [AmsQuickCreate, AmsField],
  template: `
    <ams-quick-create
      [(open)]="open"
      title="حركة جديدة"
      saveLabel="متابعة"
      [showMore]="false"
      testId="stock-entry-quick-start"
      (saved)="go()"
    >
      <div class="formgrid">
        <ams-field label="نوع الحركة" kind="select" [options]="typeOptions()" [value]="type()" (valueChange)="setType($any($event))" />
        <ams-field label="الغرض" kind="select" [options]="purposeOptions()" [value]="purpose()" (valueChange)="purpose.set($any($event) ?? '')" />
        <ams-field
          [label]="type() === 'Receipt' ? 'إلى مخزن' : 'من مخزن'"
          kind="select"
          [options]="warehouseOptions()"
          [value]="warehouseId()"
          (valueChange)="warehouseId.set($any($event) ?? '')"
        />
      </div>
      <p class="qs-hint">تُكمَل الجهة والأصناف في صفحة الحركة.</p>
      @if (error(); as msg) {
        <p class="inline-error" role="alert">{{ msg }}</p>
      }
    </ams-quick-create>
  `,
  styles: `
    .qs-hint {
      margin: 0;
      font-size: 13px;
      color: var(--text-2);
    }
  `,
})
export class StockEntryQuickStart {
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly scope = inject(ScopeStore);
  private readonly has = (p: string) => this.permissions.has(p);

  readonly open = model(false);
  /** Set by the caller just before opening. */
  readonly start = model<StockEntryStart | null>(null);

  protected readonly type = signal<StockEntryType>('Receipt');
  protected readonly purpose = signal<string>('');
  protected readonly warehouseId = signal<string>('');
  protected readonly error = signal<string | null>(null);

  protected readonly typeOptions = computed<readonly FieldOption[]>(() =>
    STOCK_ENTRY_TYPES.filter((t) => PURPOSES_BY_TYPE[t].some((p) => canCreatePurpose(p, this.has))).map((t) => ({ value: t, label: TYPE_CARDS[t].title })),
  );
  protected readonly purposeOptions = computed<readonly FieldOption[]>(() =>
    PURPOSES_BY_TYPE[this.type()].filter((p) => canCreatePurpose(p, this.has)).map((p) => ({ value: p, label: enumLabel('stockEntryPurpose', p) })),
  );
  /** The warehouses the caller may operate (the page's own list); a family issue never leaves a kitchen store. */
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scope
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && w.canOperate && !((this.purpose() === 'Family' || this.purpose() === 'FamilyReturn') && w.isKitchenStore))
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );

  constructor() {
    this.scope.ensureWarehouseScopeLoaded();
    // Every opening: the item's type and purpose, the header warehouse (or the only one).
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const s = this.start();
        const type = s?.type ?? (this.typeOptions()[0]?.value as StockEntryType | undefined) ?? 'Receipt';
        this.type.set(type);
        this.purpose.set(s?.purpose && isPickablePurpose(type, s.purpose) ? s.purpose : (this.purposeOptions()[0]?.value ?? ''));
        const selected = this.scope.selectedWarehouseId();
        const options = this.warehouseOptions();
        this.warehouseId.set(selected && options.some((o) => o.value === selected) ? selected : options.length === 1 ? options[0].value : '');
        this.error.set(null);
      });
    });
  }

  protected setType(type: StockEntryType): void {
    this.type.set(type);
    this.purpose.set(this.purposeOptions()[0]?.value ?? '');
  }

  protected go(): void {
    if (!this.purpose()) {
      this.error.set('اختر الغرض.');
      return;
    }
    if (!this.warehouseId()) {
      this.error.set('اختر المخزن.');
      return;
    }
    this.open.set(false);
    void this.router.navigate(['/inventory/stock-entries/new'], {
      queryParams: { type: this.type(), purpose: this.purpose(), warehouseId: this.warehouseId() },
    });
  }
}
