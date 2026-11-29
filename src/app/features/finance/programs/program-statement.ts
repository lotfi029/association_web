import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { formatDateOnly, formatMonth } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import type { SponsorStatement } from '@data/finance/models/program.model';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';
import { monthField, monthIso } from '../sponsorships/month/spm-shared';

/**
 * SE-4: «كشف حساب الكافل» (`GET …/sponsors/{commitmentId}/statement`): month by month what the commitment required and what
 * the sponsor paid (cash + counted goods), the running difference, every payment, and the families it shares. «إخفاء أسماء
 * الأسر» asks the API for «أسرة n» instead of names (a statement handed to the sponsor). The range is months; empty = the
 * API's default (the last 6 months), at most 24. «طباعة» prints it under the letterhead (`ams-print-page`).
 */
@Component({
  selector: 'app-program-statement',
  imports: [AmsButton, AmsField, AmsPill, AmsPrintPage],
  templateUrl: './program-statement.html',
  styleUrl: '../shared/finance.scss',
})
export class ProgramStatement {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly formatMonth = formatMonth;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly monthField = monthField;
  protected readonly enumLabel = enumLabel;

  readonly programId = input.required<string>();
  readonly commitmentId = input.required<string>();
  readonly closed = output<void>();

  protected readonly from = signal<string | null>(null);
  protected readonly to = signal<string | null>(null);
  protected readonly hideNames = signal(false);

  protected readonly statement = safeHttpResource<SponsorStatement>(() => {
    const params: Record<string, string> = {};
    const from = this.from();
    const to = this.to();
    if (from) params['from'] = from;
    if (to) params['to'] = to;
    if (this.hideNames()) params['hideNames'] = 'true';
    return { url: `/api/finance/programs/${this.programId()}/sponsors/${this.commitmentId()}/statement`, params };
  });
  protected readonly s = computed(() => safeValue(this.statement));
  protected readonly loadError = computed(() => {
    const error = this.statement.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly subtitle = computed(() => {
    const s = this.s();
    return s ? `${s.sponsorNameAr} · ${s.programNumber} ${s.programNameAr} · ${formatMonth(s.from)} – ${formatMonth(s.to)}` : '';
  });

  constructor() {
    effect(() => {
      void this.commitmentId();
      untracked(() => {
        this.from.set(null);
        this.to.set(null);
        this.hideNames.set(false);
      });
    });
  }

  protected setMonth(which: 'from' | 'to', value: unknown): void {
    const iso = monthIso(typeof value === 'string' ? value : null);
    (which === 'from' ? this.from : this.to).set(iso);
  }

  protected tone(value: number): 'success' | 'danger' | 'neutral' {
    return value > 0 ? 'success' : value < 0 ? 'danger' : 'neutral';
  }

  protected print(): void {
    window.print();
  }
}
