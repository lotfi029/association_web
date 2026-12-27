import { Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import type { ChangeFundResult } from '@data/finance/models/transaction.model';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { PICK_PROGRAM, needsProgram } from '@util/fund-tree';
import { ToastBus } from '@util/toast-bus';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsFundPicker } from '@ui/fund-picker/fund-picker';
import { AmsLoadError } from '@ui/load-state/load-state';
import { financeErrorMessage } from '../shared/finance-errors';

/** What to move: these documents, or everything that waits on one fund. `leaving`: the fund they are on, not offered. */
export interface ChangeFundAsk {
  readonly what: { readonly transactionIds: readonly string[] } | { readonly fromFundId: string };
  readonly count: number;
  readonly leaving: string | null;
}

/**
 * «تغيير الصندوق»: waiting documents move to another running fund of the user's. Opened from one document's window, from the
 * rows chosen in «الحركات», and from a fund that is about to stop. They keep their account.
 * `POST /transactions/change-fund` moves what it can; each document it left is listed here with its reason before the window closes.
 */
@Component({
  selector: 'app-change-fund-dialog',
  imports: [AmsDialog, AmsFundPicker, AmsLoadError],
  template: `
    <ams-dialog
      [open]="ask() !== null"
      title="تغيير الصندوق"
      saveLabel="نقل"
      closeLabel="تم"
      testId="change-fund"
      [showSave]="result() === null"
      [busy]="busy()"
      (saved)="move()"
      (closed)="close()"
    >
      @if (result(); as r) {
        <p role="status" data-testid="change-fund-result">{{ r.moved ? 'نُقل ' + number(r.moved) + ' من ' + number(r.moved + r.skipped.length) + '. ' : 'لم يُنقل شيء. ' }}بقيت هذه في صندوقها:</p>
        <ul class="change-fund-left" data-testid="change-fund-skipped">
          @for (s of r.skipped; track s.id) {
            <li>
              @if (s.number) {
                <bdi dir="ltr">{{ s.number }}</bdi>:
              }
              {{ s.detail }}
            </li>
          }
        </ul>
      } @else {
        <p data-testid="change-fund-what">
          {{ ask()?.count === 1 ? 'ينتقل المستند' : 'تنتقل المستندات المختارة، وعددها ' + number(ask()?.count ?? 0) + '،' }} إلى الصندوق الذي تختاره، ويبقى الحساب كما هو. لا يتغيّر رصيد أي صندوق الآن.
        </p>
        @if (funds.error()) {
          <ams-load-error [compact]="true" message="تعذّر تحميل الصناديق." (retried)="funds.reload()" />
        } @else {
          <ams-fund-picker label="الصندوق الجديد" data-testid="change-fund-to" [funds]="funds.all()" [not]="ask()?.leaving ?? null" [value]="to() || null" (valueChange)="to.set($event ?? '')" />
        }
        @if (error(); as message) {
          <p class="inline-error" role="alert" data-testid="change-fund-error">{{ message }}</p>
        }
      }
    </ams-dialog>
  `,
  styles: `
    p { margin: 0 0 var(--s3); }
    .change-fund-left { display: grid; gap: var(--s2); margin: 0; padding-inline-start: var(--s5); overflow-wrap: anywhere; }
  `,
  styleUrls: ['../shared/finance.scss'],
})
export class ChangeFundDialog {
  private readonly api = inject(TransactionsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly funds = inject(FundScopeStore);
  protected readonly number = number;

  readonly ask = input<ChangeFundAsk | null>(null);
  readonly closed = output<void>();
  /** Something moved. The window may still be open, listing what did not. */
  readonly changed = output<void>();

  protected readonly to = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly result = signal<ChangeFundResult | null>(null);

  constructor() {
    effect(() => {
      if (!this.ask()) return;
      untracked(() => {
        this.funds.ensureLoaded();
        this.to.set('');
        this.error.set(null);
        this.result.set(null);
      });
    });
  }

  protected async move(): Promise<void> {
    const ask = this.ask();
    const fundId = this.to();
    if (!ask || this.busy()) return;
    if (!fundId) {
      this.error.set('اختر الصندوق الجديد.');
      return;
    }
    if (needsProgram(this.funds.all(), fundId)) {
      this.error.set(PICK_PROGRAM);
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await firstValueFrom(this.api.changeFund({ fundId, ...ask.what }));
      if (result.moved) this.changed.emit();
      if (result.skipped.length) {
        this.result.set(result);
        return;
      }
      const name = this.funds.all().find((f) => f.id === fundId)?.nameAr ?? '';
      this.toast.show(result.moved === 1 ? `نُقل المستند إلى ${name}.` : `نُقلت المستندات إلى ${name}، وعددها ${number(result.moved)}.`, 'success');
      this.closed.emit();
    } catch (error: unknown) {
      this.error.set(financeErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  protected close(): void {
    this.closed.emit();
  }
}
