import { ProductCreateDialog } from '@features/inventory/products/product-create-dialog';
import { Component, computed, inject, input, model, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ReferenceLookupsApiService } from '@data/reference/services/reference-lookups-api.service';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { arabicIncludes } from '@util/arabic-normalize';

const TAKE = 30;

/**
 * INV2-S7: the line's product picker. With `Inventory.Products.View` it searches the active products already in
 * `ReferenceStore` (name or code); a kitchen-side caller (no product list) searches `/api/kitchen/lookups/products`.
 * `lendable` false leaves out lendable products (D12: they are only lent — every Issue and Transfer refuses them);
 * `exclude` leaves out the given product ids.
 */
@Component({
  selector: 'app-entry-product-picker',
  imports: [AmsEntityPicker, ProductCreateDialog],
  template: `
    <ams-entity-picker
      [placeholder]="'ابحث عن صنف…'"
      [hint]="'اكتب جزءًا من اسم الصنف'"
      [disabled]="disabled()"
      [loading]="loading()"
      [options]="options()"
      [selectedLabel]="selectedLabel()"
      [createLabel]="canCreate() ? '+ صنف جديد' : null"
      [(value)]="value"
      (searchChanged)="onSearch($event)"
      (createRequested)="startCreate($event)"
    />
    @if (canCreate()) {
      <app-product-create-dialog [(open)]="createOpen" [initialName]="createName()" (created)="value.set($event)" />
    }
  `,
  host: { style: 'display: block' },
})
export class EntryProductPicker {
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly lookups = inject(ReferenceLookupsApiService);

  readonly value = model<string | null>(null);
  readonly lendable = input(true);
  readonly disabled = input(false);
  /** CAT-2: offer «+ صنف جديد» under the results (needs `Inventory.Products.Create`); the new product is selected. */
  readonly allowCreate = input(false);
  protected readonly canCreate = computed(() => this.allowCreate() && !this.disabled() && this.permissions.has('Inventory.Products.Create'));
  protected readonly createOpen = signal(false);
  protected readonly createName = signal('');

  protected startCreate(text: string): void {
    this.createName.set(text);
    this.createOpen.set(true);
  }

  /** INV2-S8: product ids not offered (a count's products that already have a row). */
  readonly exclude = input<ReadonlySet<string>>(new Set());

  private readonly query = signal('');
  private readonly remote = signal<readonly EntityPickerOption[]>([]);
  protected readonly loading = signal(false);
  private requestNo = 0;
  private readonly local = this.permissions.has('Inventory.Products.View');

  protected readonly selectedLabel = computed(() => {
    const id = this.value();
    if (!id) return null;
    return this.reference.products().get(id)?.nameAr ?? '—';
  });

  protected readonly options = computed<readonly EntityPickerOption[]>(() => {
    const exclude = this.exclude();
    if (!this.local) return this.remote().filter((o) => !exclude.has(o.id));
    const q = this.query().trim();
    const out: EntityPickerOption[] = [];
    for (const p of this.reference.activeProducts().values()) {
      if (!this.lendable() && p.isLendable) continue;
      if (exclude.has(p.id)) continue;
      if (q && !arabicIncludes(p.nameAr, q)) continue;
      out.push({ id: p.id, label: p.unitNameAr ? `${p.nameAr} — ${p.unitNameAr}` : p.nameAr });
      if (out.length >= TAKE) break;
    }
    return out;
  });

  protected async onSearch(text: string): Promise<void> {
    this.query.set(text);
    if (this.local || !this.permissions.has('Kitchen.Kitchens.View')) return;
    const mine = ++this.requestNo;
    this.loading.set(true);
    try {
      const rows = await firstValueFrom(this.lookups.kitchenProducts({ search: text.trim() || undefined, take: TAKE }));
      if (mine !== this.requestNo) return;
      this.reference.resolveProducts(rows.map((r) => r.id));
      this.remote.set(rows.filter((r) => r.isActive).map((r) => ({ id: r.id, label: r.unitNameAr ? `${r.nameAr} — ${r.unitNameAr}` : r.nameAr })));
    } catch {
      if (mine === this.requestNo) this.remote.set([]);
    } finally {
      if (mine === this.requestNo) this.loading.set(false);
    }
  }
}

/**
 * INV2-S7: the family («المستفيد») picker — the active families in `ReferenceStore` (`Inventory.Beneficiaries.View`),
 * by name or number. A suspended family is offered with a warning; the API refuses only an inactive one.
 */
@Component({
  selector: 'app-entry-family-picker',
  imports: [AmsEntityPicker],
  template: `
    <ams-entity-picker
      [label]="label()"
      [placeholder]="'ابحث بالاسم أو الرقم…'"
      [hint]="'اكتب جزءًا من اسم المستفيد أو رقمه'"
      [disabled]="disabled()"
      [options]="options()"
      [selectedLabel]="selectedLabel()"
      [(value)]="value"
      (searchChanged)="query.set($event)"
    />
  `,
  host: { style: 'display: block' },
})
export class EntryFamilyPicker {
  private readonly reference = inject(ReferenceStore);

  readonly value = model<string | null>(null);
  readonly label = input('المستفيد');
  readonly disabled = input(false);
  protected readonly query = signal('');

  protected readonly selectedLabel = computed(() => {
    const id = this.value();
    if (!id) return null;
    const family = this.reference.beneficiaries().get(id);
    return family ? `${family.fullNameAr} (${family.number})` : '—';
  });

  protected readonly options = computed<readonly EntityPickerOption[]>(() => {
    const q = this.query().trim();
    const out: EntityPickerOption[] = [];
    for (const f of this.reference.activeBeneficiaries().values()) {
      if (q && !arabicIncludes(f.fullNameAr, q) && !f.number.includes(q)) continue;
      out.push({ id: f.id, label: `${f.fullNameAr} (${f.number})${f.isSuspended ? ' — موقوفة (تنبيه)' : ''}` });
      if (out.length >= TAKE) break;
    }
    return out;
  });
}
