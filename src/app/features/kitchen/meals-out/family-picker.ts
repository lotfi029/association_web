import { Component, inject, input, model, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { KitchenLookupsApiService, type BeneficiaryLookupItem } from '@data/kitchen/kitchen-lookups-api.service';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';

/**
 * KW6 (MD-2): the family picker of a «مستفيدون» meal distribution line - `GET /api/kitchen/lookups/beneficiaries`
 * (`Kitchen.MealDistributions.View`, active families only). A suspended family is still allowed; the option says so.
 */
@Component({
  selector: 'app-family-picker',
  imports: [AmsEntityPicker],
  template: `
    <ams-entity-picker
      [label]="label()"
      placeholder="ابحث برقم الأسرة أو اسم العائل"
      [options]="options()"
      [loading]="loading()"
      [selectedLabel]="selectedLabel()"
      [value]="value()"
      (valueChange)="pick($event)"
      (searchChanged)="search($event)"
      (cleared)="clear()"
    />
  `,
  host: { style: 'display: block' },
})
export class FamilyPicker {
  private readonly lookups = inject(KitchenLookupsApiService);
  readonly label = input('الأسرة');
  readonly value = model<string | null>(null);
  readonly selectedLabel = model<string | null>(null);

  protected readonly options = signal<readonly EntityPickerOption[]>([]);
  protected readonly loading = signal(false);
  private rows: readonly BeneficiaryLookupItem[] = [];
  private seq = 0;

  protected async search(text: string): Promise<void> {
    const mine = ++this.seq;
    this.loading.set(true);
    try {
      const rows = await firstValueFrom(this.lookups.searchBeneficiaries(text));
      if (mine !== this.seq) return;
      this.rows = rows;
      this.options.set(
        rows.filter((r) => r.isActive).map((r) => ({ id: r.id, label: `${r.number} — ${r.fullNameAr}${r.isSuspended ? ' (موقوفة)' : ''}` })),
      );
    } catch {
      if (mine === this.seq) this.options.set([]);
    } finally {
      if (mine === this.seq) this.loading.set(false);
    }
  }

  protected pick(id: string | null): void {
    this.value.set(id);
    const row = this.rows.find((r) => r.id === id);
    this.selectedLabel.set(row ? `${row.number} — ${row.fullNameAr}` : null);
  }

  protected clear(): void {
    this.value.set(null);
    this.selectedLabel.set(null);
  }
}
