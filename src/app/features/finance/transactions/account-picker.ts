import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { money } from '@core/format/format';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type { AccountLookupItem } from '@data/finance/models/finance-lookup.model';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';

/**
 * W9: an account search-select over `GET /lookups/accounts?fundId&search` (active, in-scope accounts with their balance).
 * The lookup answers at most 50 rows, so a plain `<select>` would silently drop accounts on a busy database: the first
 * 50 show on focus, and typing searches by name or number. `picked` hands the whole row (fund, fund kind, type,
 * balance) to the caller; `selectedLabel` shows a current account that is not among the rows loaded (an edit).
 * `firstFundId` puts one fund's accounts on top without hiding the others; `listed` hands over each answer's rows.
 */
@Component({
  selector: 'app-account-picker',
  imports: [AmsEntityPicker],
  template: `
    <ams-entity-picker
      [label]="label()"
      [hint]="hint()"
      placeholder="ابحث باسم الحساب أو رقمه…"
      [loading]="loading()"
      [options]="options()"
      [selectedLabel]="shownLabel()"
      [value]="value()"
      (valueChange)="choose($event)"
      (searchChanged)="search($event)"
    />
  `,
  host: { style: 'display: block' },
})
export class AccountPicker {
  private readonly lookups = inject(FinanceLookupsApiService);

  readonly label = input('الحساب');
  readonly hint = input('');
  /** `null` = every fund in the caller's scope. */
  readonly fundId = input<string | null>(null);
  /** This fund's accounts come first; the others stay in the list. */
  readonly firstFundId = input<string | null>(null);
  /** The current account's name when it is not among the loaded rows. */
  readonly selectedLabel = input<string | null>(null);
  readonly value = model<string | null>(null);
  readonly picked = output<AccountLookupItem | null>();
  readonly listed = output<readonly AccountLookupItem[]>();

  private readonly rows = signal<readonly AccountLookupItem[]>([]);
  private readonly known = signal<ReadonlyMap<string, AccountLookupItem>>(new Map());
  protected readonly loading = signal(false);
  private requestNo = 0;

  protected readonly options = computed<readonly EntityPickerOption[]>(() => {
    const first = this.firstFundId();
    const rows = this.rows();
    const ordered = first ? [...rows.filter((a) => a.fundId === first), ...rows.filter((a) => a.fundId !== first)] : rows;
    return ordered.map((a) => ({ id: a.id, label: `${a.nameAr} — ${a.fundNameAr} (${money(a.balance)})` }));
  });
  protected readonly shownLabel = computed(() => {
    const id = this.value();
    if (!id) return null;
    const row = this.known().get(id);
    return row ? `${row.nameAr} — ${row.fundNameAr}` : (this.selectedLabel() ?? 'حساب محدد');
  });

  constructor() {
    // The first page (no search) on every fund change, so the list is ready on focus.
    effect(() => {
      this.fundId();
      untracked(() => void this.search(''));
    });
  }

  protected async search(text: string): Promise<void> {
    const mine = ++this.requestNo;
    this.loading.set(true);
    try {
      const rows = await firstValueFrom(this.lookups.accounts({ fundId: this.fundId(), search: text.trim() || null }));
      if (mine !== this.requestNo) return;
      this.rows.set(rows);
      this.known.update((m) => new Map([...m, ...rows.map((r) => [r.id, r] as const)]));
      this.listed.emit(rows);
    } catch {
      if (mine === this.requestNo) this.rows.set([]);
    } finally {
      if (mine === this.requestNo) this.loading.set(false);
    }
  }

  protected choose(id: string | null): void {
    this.value.set(id);
    this.picked.emit(id ? (this.known().get(id) ?? null) : null);
  }
}
