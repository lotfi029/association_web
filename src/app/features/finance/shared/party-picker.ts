import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { safeRxResource } from '@util/safe-resource';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsSupplierLookupPicker, type SupplierLookupQuery } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import type { RegisterParty } from '../transactions/register-filters';

export interface PickedParty {
  readonly type: RegisterParty;
  readonly id: string;
}

/**
 * The party filter of the register: whose documents, then a search for the one. A family is searched in the Finance family lookup
 * (`Finance.Transactions.View`, the register's own gate); a sponsor and a supplier in the supplier lookup, offered only to who may
 * read it. The page knows the chosen name, also when it opens from an address.
 */
@Component({
  selector: 'app-party-picker',
  imports: [AmsEntityPicker, AmsField, AmsSupplierLookupPicker],
  template: `
    <ams-field label="نوع الطرف" kind="select" [options]="typeOptions()" [value]="shownType() ?? ''" (valueChange)="setType($event)" data-testid="party-filter-type" />
    @switch (shownType()) {
      @case ('Family') {
        <ams-entity-picker
          label="الأسرة"
          [options]="families()"
          [loading]="found.isLoading()"
          [selectedLabel]="chosen()"
          [value]="partyId()"
          (valueChange)="pick($event)"
          (searchChanged)="search.set($event)"
          (cleared)="pick(null)"
          data-testid="party-filter-party"
        />
      }
      @case ('Sponsor') {
        <ams-supplier-lookup-picker label="الكفيل" [activeOnly]="false" [search]="searchSponsors" [selectedLabel]="chosen()" [value]="partyId()" (valueChange)="pick($event)" data-testid="party-filter-party" />
      }
      @case ('Supplier') {
        <ams-supplier-lookup-picker label="المورد" [activeOnly]="false" [search]="searchSuppliers" [selectedLabel]="chosen()" [value]="partyId()" (valueChange)="pick($event)" data-testid="party-filter-party" />
      }
    }
  `,
})
export class PartyPicker {
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly reference = inject(ReferenceStore);

  readonly type = input<RegisterParty | null>(null);
  readonly partyId = input<string | null>(null);
  readonly partyName = input<string | null>(null);
  readonly changed = output<PickedParty | null>();

  protected readonly typeOptions = computed<readonly FieldOption[]>(() => {
    const suppliers = this.reference.canLookupSuppliers();
    return [
      { value: '', label: 'الكل' },
      ...(suppliers ? [{ value: 'Sponsor', label: 'كفيل' }] : []),
      { value: 'Family', label: 'أسرة' },
      ...(suppliers ? [{ value: 'Supplier', label: 'مورد' }] : []),
    ];
  });
  protected readonly searchSuppliers = (query: SupplierLookupQuery) => this.reference.searchSuppliers(query);
  protected readonly searchSponsors = (query: SupplierLookupQuery) => this.reference.searchSuppliers({ ...query, feature: 'Sponsorship' });
  protected readonly chosen = computed(() => (this.partyId() ? (this.partyName() ?? '—') : null));

  /** A type chosen but no party yet: kept here (the page only takes a complete choice). */
  private readonly pending = signal<RegisterParty | null>(null);
  protected readonly shownType = computed(() => this.pending() ?? this.type());

  protected readonly search = signal('');
  protected readonly found = safeRxResource({
    params: () => (this.shownType() === 'Family' ? { search: this.search().trim() || null } : undefined),
    stream: ({ params }) => this.lookups.beneficiaries({ ...params, take: 20 }),
  });
  protected readonly families = computed<readonly EntityPickerOption[]>(() => (this.found.value() ?? []).map((f) => ({ id: f.id, label: `${f.fullNameAr} — ${f.number}` })));

  protected setType(value: unknown): void {
    this.pending.set((value || null) as RegisterParty | null);
    this.changed.emit(null);
  }

  protected pick(id: string | null): void {
    const type = this.shownType();
    this.pending.set(type);
    this.changed.emit(id && type ? { type, id } : null);
  }
}
