import { Component, computed, inject, input, model, signal } from '@angular/core';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { arabicIncludes } from '@util/arabic-normalize';

const TAKE = 30;

/**
 * INV3-W2: a document line's item picker - the active stock items of `ReferenceStore.activeItems()` (plain items and
 * variants, never a template - D4), by name or code. `lendable` false leaves the lending items out (an SI or SA refuses
 * them); `lendableOnly` keeps only them; `exclude` leaves out ids already on the document.
 */
@Component({
  selector: 'app-item-picker',
  imports: [AmsEntityPicker],
  template: `
    <ams-entity-picker
      [label]="label()"
      [placeholder]="'ابحث عن صنف بالاسم أو الكود…'"
      [hint]="'القالب لا يُخزَّن — اختر أحد متغيراته'"
      [disabled]="disabled()"
      [options]="options()"
      [selectedLabel]="selectedLabel()"
      [(value)]="value"
      (searchChanged)="query.set($event)"
    />
  `,
  host: { style: 'display: block' },
})
export class ItemPicker {
  private readonly reference = inject(ReferenceStore);

  readonly value = model<string | null>(null);
  readonly label = input('');
  readonly disabled = input(false);
  readonly lendable = input(true);
  readonly lendableOnly = input(false);
  readonly exclude = input<ReadonlySet<string>>(new Set());
  protected readonly query = signal('');

  protected readonly selectedLabel = computed(() => {
    const id = this.value();
    if (!id) return null;
    const item = this.reference.items().get(id);
    return item ? `${item.nameAr}${item.code ? ` (${item.code})` : ''}` : '—';
  });

  protected readonly options = computed<readonly EntityPickerOption[]>(() => {
    const q = this.query().trim();
    const exclude = this.exclude();
    const out: EntityPickerOption[] = [];
    for (const item of this.reference.activeItems().values()) {
      if (!this.lendable() && item.isLendable) continue;
      if (this.lendableOnly() && !item.isLendable) continue;
      if (exclude.has(item.id)) continue;
      if (q && !arabicIncludes(item.nameAr, q) && !item.code.toUpperCase().includes(q.toUpperCase())) continue;
      out.push({ id: item.id, label: `${item.nameAr}${item.code ? ` · ${item.code}` : ''}` });
      if (out.length >= TAKE) break;
    }
    return out;
  });
}

/**
 * The family («المستفيد») picker - the active families in `ReferenceStore` (`Inventory.Beneficiaries.View`), by name or
 * number. A suspended family is offered with a warning; the API refuses only an inactive one. (INV2's `EntryFamilyPicker`,
 * moved here with the documents.)
 */
@Component({
  selector: 'app-family-picker',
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
export class FamilyPicker {
  private readonly reference = inject(ReferenceStore);

  readonly value = model<string | null>(null);
  readonly label = input('المستفيد');
  readonly disabled = input(false);
  protected readonly query = signal('');

  protected readonly selectedLabel = computed(() => {
    const id = this.value();
    if (!id) return null;
    const family = this.reference.beneficiaries().get(id);
    // A word joiner beside each hyphen: the number stays on one line.
    return family ? `${family.fullNameAr} (${family.number.replaceAll('-', '\u2060-\u2060')})` : '—';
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
