import { Component, computed, effect, input, signal, untracked } from '@angular/core';
import { addDays, formatDateOnly, todayCairo } from '@core/date/date';
import { money, number } from '@core/format/format';
import type { DueRow, ProgramDetail, ProgramDueList } from '@data/finance/models/program.model';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsPill, priorityVariant } from '@ui/pill/pill';
import { safeValue } from '../shared/finance-errors';

/**
 * SE-2: «المستحقات» - every occurrence of the program's support entries in a range (≤ 366 days), in the API's order
 * (priority, urgent need lines, due date). Availability runs down that order: cash against the fund's accounts, goods per
 * item and warehouse. Every figure is the API's.
 */
@Component({
  selector: 'app-program-due',
  imports: [AmsButton, AmsDateRange, AmsPill],
  templateUrl: './program-due.html',
  styleUrl: '../shared/finance.scss',
})
export class ProgramDue {
  protected readonly money = money;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly priorityVariant = priorityVariant;

  readonly program = input.required<ProgramDetail>();

  protected readonly from = signal(todayCairo());
  protected readonly to = signal(addDays(todayCairo(), 30));
  protected readonly listedOnly = signal(false);

  protected readonly due = safeHttpResource<ProgramDueList>(() => {
    const from = this.from();
    const to = this.to();
    if (!from || !to) return undefined;
    return {
      url: `/api/finance/programs/${this.program().id}/due`,
      params: { from, to, listedOnly: this.listedOnly() },
    };
  });
  protected readonly list = computed(() => safeValue(this.due));
  protected readonly rows = computed(() => this.list()?.rows ?? []);
  protected readonly loadError = computed(() => this.due.error() !== undefined && this.due.error() !== null);

  constructor() {
    effect(() => {
      void this.program().id;
      untracked(() => {
        this.from.set(todayCairo());
        this.to.set(addDays(todayCairo(), 30));
        this.listedOnly.set(false);
      });
    });
  }

  protected whatText(r: DueRow): string {
    return r.kind === 'Cash' ? money(r.amount ?? 0) : `${number(r.quantity ?? 0)} ${r.itemNameAr ?? ''}`.trim();
  }

  protected availabilityText(r: DueRow): string {
    if (r.shortage <= 0) return 'متاح';
    return r.kind === 'Cash' ? `عجز ${money(r.shortage)}` : `عجز ${number(r.shortage)}`;
  }
}
