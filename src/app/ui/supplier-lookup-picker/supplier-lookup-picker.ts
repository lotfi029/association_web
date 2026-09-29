import { Component, computed, input, model, signal } from '@angular/core';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';

/** One row of the supplier lookup, as the caller's search returns it (`data/reference` `ReferenceSupplier`). */
export interface SupplierLookupOption {
  readonly id: string;
  readonly nameAr: string;
  readonly supplierType: string;
  readonly isActive: boolean;
}

/** The query this picker asks its caller to run (`GET /api/suppliers/lookup?search&type&activeOnly`). */
export interface SupplierLookupQuery {
  readonly search: string;
  readonly type?: string;
  readonly activeOnly?: boolean;
}

/** `SupplierType` names → Arabic, for the option's suffix (`Suppliers.Contracts` `SupplierType`). */
const SUPPLIER_TYPE_AR: Readonly<Record<string, string>> = {
  DonorIndividual: 'متبرع فرد',
  DonorOrganisation: 'جهة مانحة',
  Vendor: 'مورد',
};

/**
 * W0 (web chain, R1): the sponsor / donor / payee picker every later session uses (meal sponsor W5, season
 * sponsors W6, finance payees and sponsors W9-W10). It wraps `ams-entity-picker` and stays inside the `ui`
 * boundary (no data access): the caller hands it `search`, normally `ReferenceStore.searchSuppliers`, which
 * calls `GET /api/suppliers/lookup` — the one supplier read Kitchen and Finance roles may use — and
 * `selectedLabel` from `ReferenceStore.suppliers()` (resolved through the lookup's `ids` mode).
 *
 * `type` narrows the list (`Donor` = both donor types, `Vendor`, or one supplier type); `activeOnly` defaults to
 * true, so an inactive supplier is never *offered* (it still resolves by id on an existing document).
 */
@Component({
  selector: 'ams-supplier-lookup-picker',
  imports: [AmsEntityPicker],
  template: `
    <ams-entity-picker
      [label]="label()"
      [hint]="hint()"
      [placeholder]="placeholder()"
      [disabled]="disabled()"
      [loading]="loading()"
      [options]="options()"
      [selectedLabel]="selectedLabel()"
      [(value)]="value"
      (searchChanged)="onSearch($event)"
    />
  `,
  host: { style: 'display: block' },
})
export class AmsSupplierLookupPicker {
  readonly label = input<string>('');
  readonly hint = input<string>('اكتب جزءًا من الاسم');
  readonly placeholder = input<string>('ابحث عن مورد أو متبرع…');
  readonly disabled = input(false);
  readonly type = input<string | undefined>(undefined);
  readonly activeOnly = input(true);
  /** Runs the lookup; `ReferenceStore.searchSuppliers` in every feature. */
  readonly search = input.required<(query: SupplierLookupQuery) => Promise<readonly SupplierLookupOption[]>>();
  readonly selectedLabel = input<string | null>(null);

  readonly value = model<string | null>(null);

  protected readonly loading = signal(false);
  private readonly rows = signal<readonly SupplierLookupOption[]>([]);
  private requestNo = 0;

  protected readonly options = computed<readonly EntityPickerOption[]>(() =>
    this.rows().map((row) => ({
      id: row.id,
      label: SUPPLIER_TYPE_AR[row.supplierType] ? `${row.nameAr} — ${SUPPLIER_TYPE_AR[row.supplierType]}` : row.nameAr,
      disabled: !row.isActive,
    })),
  );

  protected async onSearch(text: string): Promise<void> {
    const mine = ++this.requestNo;
    this.loading.set(true);
    try {
      const rows = await this.search()({ search: text.trim(), type: this.type(), activeOnly: this.activeOnly() });
      if (mine === this.requestNo) this.rows.set(rows);
    } catch {
      if (mine === this.requestNo) this.rows.set([]);
    } finally {
      if (mine === this.requestNo) this.loading.set(false);
    }
  }
}
