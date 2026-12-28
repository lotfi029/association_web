import { Component, computed, input } from '@angular/core';

/** What the note says about a fund. The three figures are null for a caller who may not see money. */
export interface FundNoteFund {
  readonly fundNameAr: string;
  readonly balance: number | null;
  readonly waiting: number | null;
  readonly missing: number | null;
  readonly enough: boolean;
}

/** A fund's name in a sentence, «صندوق» said once. It is isolated (U+2068 … U+2069), so a figure after it keeps its place
 * whatever it ends with. */
export function fundInText(nameAr: string): string {
  return `\u2068${nameAr.startsWith('صندوق ') ? nameAr : `صندوق ${nameAr}`}\u2069`;
}

/** The note's words. */
export function fundNoteText(fund: FundNoteFund, money: (value: number) => string): string {
  const name = fundInText(fund.fundNameAr);
  if (fund.balance === null || fund.waiting === null || fund.missing === null) {
    return `رصيد ${name} ${fund.enough ? 'يكفي.' : 'لا يكفي الآن.'}`;
  }
  // An amount ends with the full stop of «ج.م.», which a comma replaces.
  const held = `في ${name} ${money(fund.balance).replace(/\.$/, '')}، ينتظر الترحيل منها ${money(fund.waiting)}`;
  return fund.enough ? held : `${held} ينقصه ${money(fund.missing)}`;
}

/**
 * association_docs#138: the line a module's window shows before its money is sent to Finance - what the fund has, what
 * already waits to leave it and what is missing, or only whether it is enough for a caller who may not see money. A quiet
 * line, or a warning when the fund is short; it never blocks anything. Data-free: the window reads the check
 * (`data/finance/fund-check.ts`) and passes the money formatter in, and shows the note only when there is an answer.
 */
@Component({
  selector: 'ams-fund-note',
  template: `<p class="ams-fund-note" [class.ams-fund-note--short]="!fund().enough" role="status" data-testid="fund-note">{{ text() }}</p>`,
  styles: `
    :host {
      display: block;
      margin-block: var(--s3);
    }
    .ams-fund-note {
      margin: 0;
      padding: var(--s2) var(--s3);
      border-radius: var(--r-input);
      background: var(--subsurface);
      color: var(--text-2);
      font-size: var(--fs-sm);
      overflow-wrap: anywhere;
    }
    .ams-fund-note--short {
      border-inline-start: 3px solid var(--warning);
      background: var(--warning-bg);
      color: var(--text);
    }
  `,
})
export class AmsFundNote {
  readonly fund = input.required<FundNoteFund>();
  readonly money = input.required<(value: number) => string>();
  protected readonly text = computed(() => fundNoteText(this.fund(), this.money()));
}
