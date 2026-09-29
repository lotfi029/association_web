import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type { FinanceEmployeeLookupItem } from '@data/finance/models/finance-lookup.model';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';

/**
 * W8 (WA G-A1): the employee picker of the fund access list and of an account's custodian, over
 * `GET /api/finance/lookups/employees?search&take` (active employees only). The caller renders it only for a
 * `Finance.Funds.AssignAccess` or `Finance.Accounts.Manage` holder (the endpoint's gate — never a 403) and supplies the
 * chosen employee's label; `picked` hands back the whole row so the caller can show its name without another call.
 */
@Component({
  selector: 'app-finance-employee-picker',
  imports: [AmsEntityPicker],
  template: `
    <ams-entity-picker
      [label]="label()"
      hint="ابحث بالاسم أو رقم الموظف"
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
export class FinanceEmployeePicker {
  private readonly lookups = inject(FinanceLookupsApiService);

  readonly label = input('الموظف');
  readonly value = input<string | null>(null);
  readonly selectedLabel = input<string | null>(null);
  readonly disabled = input(false);
  /** Ids to leave out of the results (already on the access list). */
  readonly exclude = input<readonly string[]>([]);
  readonly picked = output<FinanceEmployeeLookupItem | null>();

  private readonly results = signal<readonly FinanceEmployeeLookupItem[]>([]);
  protected readonly searching = signal(false);
  protected readonly options = computed<readonly EntityPickerOption[]>(() => {
    const excluded = new Set(this.exclude());
    return this.results()
      .filter((e) => !excluded.has(e.id))
      .map((e) => ({ id: e.id, label: `${e.fullNameAr} — ${e.employeeNumber}` }));
  });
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
      const rows = await firstValueFrom(this.lookups.employees({ search: term, take: 20 }));
      if (seq === this.searchSeq) this.results.set(rows);
    } catch {
      if (seq === this.searchSeq) this.results.set([]);
    } finally {
      if (seq === this.searchSeq) this.searching.set(false);
    }
  }

  protected onPicked(id: string | null): void {
    this.picked.emit(id ? (this.results().find((e) => e.id === id) ?? null) : null);
  }
}
