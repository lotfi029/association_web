import { Component, computed, effect, inject, model, output, signal, untracked } from '@angular/core';
import { ScopeStore } from '@data/reference/scope.store';
import { EntryFamilyPicker } from '@features/inventory/stock-entries/form/entry-pickers';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import type { LendingPreset } from './lending-wizard';

/**
 * FW (pattern B): «إعارة جديدة» opens this window first - the household, the warehouse and the purpose. «متابعة» opens
 * the one lending wizard with them already chosen (`LendingPreset`); the wizard picks the devices and saves.
 */
@Component({
  selector: 'app-lending-quick-start',
  imports: [AmsQuickCreate, AmsField, EntryFamilyPicker],
  template: `
    <ams-quick-create [(open)]="open" title="إعارة جديدة" saveLabel="متابعة" [showMore]="false" testId="lending-quick-start" (saved)="go()">
      <app-entry-family-picker [(value)]="familyId" />
      <ams-field label="المخزن" kind="select" [options]="warehouseOptions()" [value]="warehouseId()" (valueChange)="warehouseId.set($any($event) ?? '')" />
      <ams-field label="الغرض" [value]="purpose()" (valueChange)="purpose.set($any($event) ?? '')" />
      <p class="qs-hint">تُختار الأجهزة ومدة الإعارة والتعهد في الخطوات التالية.</p>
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
export class LendingQuickStart {
  private readonly scope = inject(ScopeStore);

  readonly open = model(false);
  readonly continued = output<LendingPreset>();

  protected readonly familyId = signal<string | null>(null);
  protected readonly warehouseId = signal('');
  protected readonly purpose = signal('');
  protected readonly error = signal<string | null>(null);

  /** The wizard's own warehouse list (main warehouses the caller may operate). */
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scope
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && !w.isKitchenStore && this.scope.canOperateWarehouse(w.id))
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );

  constructor() {
    this.scope.ensureWarehouseScopeLoaded();
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.familyId.set(null);
        this.purpose.set('');
        this.error.set(null);
        const selected = this.scope.selectedWarehouseId();
        const options = this.warehouseOptions();
        this.warehouseId.set(selected && options.some((o) => o.value === selected) ? selected : (options[0]?.value ?? ''));
      });
    });
  }

  protected go(): void {
    const familyId = this.familyId();
    if (!familyId) return void this.error.set('اختر المستفيد.');
    if (!this.warehouseId()) return void this.error.set('اختر المخزن.');
    if (!this.purpose().trim()) return void this.error.set('اكتب الغرض.');
    this.open.set(false);
    this.continued.emit({ familyId, warehouseId: this.warehouseId(), purpose: this.purpose().trim() });
  }
}
