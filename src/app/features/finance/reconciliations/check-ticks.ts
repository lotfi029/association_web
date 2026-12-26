import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, input, output, signal } from '@angular/core';
import { money } from '@core/format/format';
import type { ReconciliationCandidate } from '@data/finance/models/reconciliation.model';
import { AmsButton } from '@ui/button/button';
import { formatDateOnly } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { OTHER_FUND } from '../accounts/movement-view';

/** The rows drawn at first, and by each «عرض المزيد». */
const STEP = 50;

/**
 * The movements of a bank check, each with its box: ticked = on the bank's statement. The host keeps what is unticked for
 * every movement, drawn or not, so a long list is right before it is all on screen. Read only: a mark in place of the box.
 */
@Component({
  selector: 'app-check-ticks',
  imports: [AmsButton, NgTemplateOutlet],
  template: `
    <div class="ticks__head">
      <h3 class="sechead">{{ editable() ? 'الظاهر في الكشف' : 'حركات الحساب حتى التاريخ' }}</h3>
      <span class="muted" data-testid="ticks-count">{{ ticked() }} من {{ rows().length }}</span>
    </div>
    @if (editable()) {
      <p class="hint">أزل العلامة عن حركة لم تظهر في الكشف بعد. تبقى للمطابقة التالية.</p>
    }
    @if (rows().length) {
      <ul class="ticks" data-testid="candidates">
        @for (c of shown(); track c.ledgerEntryId) {
          <li>
            @if (editable()) {
              <label class="ticks__row" [for]="'tick-' + c.ledgerEntryId" [attr.data-entry]="c.ledgerEntryId">
                <input [id]="'tick-' + c.ledgerEntryId" type="checkbox" [checked]="!unticked().has(c.ledgerEntryId)" [disabled]="disabled()" (change)="toggled.emit(c.ledgerEntryId)" />
                <ng-container [ngTemplateOutlet]="row" [ngTemplateOutletContext]="{ $implicit: c }" />
              </label>
            } @else {
              <div class="ticks__row" [attr.data-entry]="c.ledgerEntryId">
                <span class="ticks__mark">{{ unticked().has(c.ledgerEntryId) ? 'لم تظهر' : 'ظهرت' }}</span>
                <ng-container [ngTemplateOutlet]="row" [ngTemplateOutletContext]="{ $implicit: c }" />
              </div>
            }
          </li>
        }
      </ul>
      <ng-template #row let-c>
        <span class="ticks__text">
          <b>{{ c.otherFund ? otherFund : enumLabel('ledgerEntryType', c.entryType) }}</b>
          <span class="muted">
            @if (c.transactionNumber && !c.otherFund) {
              <bdi dir="ltr">{{ c.transactionNumber }}</bdi> ·
            }
            {{ formatDateOnly(c.date) }}
          </span>
        </span>
        <strong class="num" [class.ticks__in]="c.amount > 0" [class.ticks__out]="c.amount < 0">{{ money(c.amount) }}</strong>
      </ng-template>
      <div class="ticks__more">
        @if (shown().length < rows().length) {
          <ams-button size="sm" data-testid="ticks-more" (click)="limit.set(limit() + step)">عرض المزيد ({{ rows().length - shown().length }})</ams-button>
        }
        @if (editable() && ticked() < rows().length) {
          <ams-button size="sm" variant="ghost" [disabled]="disabled()" data-testid="ticks-all" (click)="tickAll.emit()">تعليم كل الحركات</ams-button>
        }
      </div>
    } @else {
      <p class="hint" data-testid="candidates">لا حركات جديدة حتى هذا التاريخ منذ آخر مطابقة.</p>
    }
  `,
  styleUrls: ['../shared/finance.scss', './reconciliations.scss'],
})
export class CheckTicks {
  readonly rows = input.required<readonly ReconciliationCandidate[]>();
  readonly unticked = input.required<ReadonlySet<string>>();
  readonly editable = input(false);
  readonly disabled = input(false);
  /** Another check's rows start from the first ones again. */
  readonly checkId = input<string | null>(null);
  readonly toggled = output<string>();
  readonly tickAll = output<void>();

  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly otherFund = OTHER_FUND;
  protected readonly step = STEP;
  protected readonly limit = signal(STEP);
  protected readonly shown = computed(() => this.rows().slice(0, this.limit()));
  protected readonly ticked = computed(() => this.rows().filter((r) => !this.unticked().has(r.ledgerEntryId)).length);

  constructor() {
    effect(() => {
      this.checkId();
      this.limit.set(STEP);
    });
  }
}
