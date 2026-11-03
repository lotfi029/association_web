import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type { FinanceBeneficiaryLookupItem } from '@data/finance/models/finance-lookup.model';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';

/**
 * W10: the beneficiary picker of the sponsorship screens, over `GET /api/finance/lookups/beneficiaries?search&take` (active
 * beneficiaries only; `Finance.Sponsorships.View` is one of the lookup's two gates, so every caller of these screens holds
 * it). The caller supplies the chosen beneficiary's label; `picked` hands back the whole row.
 */
@Component({
  selector: 'app-finance-beneficiary-picker',
  imports: [AmsEntityPicker],
  template: `
    <ams-entity-picker
      [label]="label()"
      hint="ابحث بالاسم أو رقم المستفيد"
      placeholder="ابحث عن مستفيد…"
      [options]="options()"
      [loading]="searching()"
      [value]="value()"
      [selectedLabel]="selectedLabel()"
      [disabled]="disabled()"
      (valueChange)="onPicked($event)"
      (cleared)="onPicked(null)"
      (searchChanged)="search($event)"
    />
  `,
})
export class FinanceBeneficiaryPicker {
  private readonly lookups = inject(FinanceLookupsApiService);

  readonly label = input('المستفيد');
  readonly value = input<string | null>(null);
  readonly selectedLabel = input<string | null>(null);
  readonly disabled = input(false);
  readonly picked = output<FinanceBeneficiaryLookupItem | null>();

  private readonly results = signal<readonly FinanceBeneficiaryLookupItem[]>([]);
  protected readonly searching = signal(false);
  protected readonly options = computed<readonly EntityPickerOption[]>(() =>
    this.results().map((b) => ({ id: b.id, label: `مستفيد ${b.fullNameAr} — ${b.number}${b.isSuspended ? ' — موقوفة (تنبيه)' : ''}` })),
  );
  private searchSeq = 0;

  protected async search(text: string): Promise<void> {
    const seq = ++this.searchSeq;
    const term = text.trim();
    if (!term) {
      this.results.set([]);
      return;
    }
    this.searching.set(true);
    try {
      const rows = await firstValueFrom(this.lookups.beneficiaries({ search: term, take: 20 }));
      if (seq === this.searchSeq) this.results.set(rows);
    } catch {
      if (seq === this.searchSeq) this.results.set([]);
    } finally {
      if (seq === this.searchSeq) this.searching.set(false);
    }
  }

  protected onPicked(id: string | null): void {
    this.picked.emit(id ? (this.results().find((b) => b.id === id) ?? null) : null);
  }
}
