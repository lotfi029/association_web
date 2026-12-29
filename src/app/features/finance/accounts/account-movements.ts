import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { injectRecordOpener } from '@core/nav/record-window';
import type { AccountStatement, AccountStatementRow } from '@data/finance/models/finance-report.model';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsOpener } from '@ui/opener/opener';
import { AmsTableCards } from '@ui/table/table-cards';
import { AmsPager } from '@ui/pager/pager';
import { safeHttpResource } from '@util/safe-resource';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';
import { movementView } from './movement-view';
import { OpeningBalanceDialog } from './opening-balance-dialog';

/** Before any movement: the statement always asks from a day to a day. */
const FIRST_DAY = '2000-01-01';
const PAGE_SIZE = 20;

/**
 * Every movement on one account, newest first, each with the balance after it: `GET /reports/account-statement`
 * (`Finance.Reports.View`, the host's gate). With no dates it is the whole account, so its first row's balance is the
 * account's. A row opens its document in the document's own window, and a starting balance, which has none, in
 * `OpeningBalanceDialog`; a movement of a fund the user may not see opens nothing (`movementView`).
 */
@Component({
  selector: 'app-account-movements',
  imports: [AmsDateRange, AmsOpener, AmsPager, AmsTableCards, OpeningBalanceDialog, RouterLink],
  template: `
    <div class="record-tab" [class.ams-frame-scroll]="onPage()">
    <ng-content />
    <section class="moves" aria-label="حركات الحساب">
    <div class="moves__tools">
      <ams-date-range fromLabel="من تاريخ" toLabel="إلى تاريخ" [from]="from()" [to]="to()" (fromChange)="setFrom($event)" (toChange)="setTo($event)" />
      <a class="btn-link" routerLink="/reports" [queryParams]="reportQuery()" data-testid="account-statement-link">كشف الحساب للطباعة والتصدير</a>
    </div>
    @if (backwards()) {
      <p class="inline-error" role="alert">تاريخ البداية بعد تاريخ النهاية.</p>
    } @else if (errorMessage(); as msg) {
      <p class="note note--danger" role="alert">{{ msg }}</p>
    } @else if (data(); as s) {
      @if (from()) {
        <p class="hint" data-testid="moves-opening">الرصيد قبل {{ formatDateOnly(from()) }}: <span class="num">{{ money(s.opening) }}</span></p>
      }
      @if (rows().length) {
        <div class="table-wrap">
          <table amsCards class="lines ams-cards-phone" data-testid="account-movements">
            <thead>
              <tr>
                <th scope="col" class="lines__name">الحركة</th>
                <th scope="col">التاريخ</th>
                <th scope="col" class="num">المبلغ</th>
                <th scope="col" class="num">الرصيد بعدها</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.row.ledgerEntryId) {
                <tr [attr.data-entry]="r.row.ledgerEntryId">
                  <td>
                    <div class="frd-title">
                      @if (r.open; as open) {
                        <div class="one-line"><ams-opener look="name" testId="movement-open" [hover]="r.view.title" (click)="open()">{{ r.view.title }}</ams-opener></div>
                      } @else {
                        <b class="ams-row__name one-line" [title]="r.view.title">{{ r.view.title }}</b>
                      }
                      <span class="frd-title__sub one-line">
                        {{ r.view.kind }}
                        @if (r.view.number) {
                          · <bdi dir="ltr">{{ r.view.number }}</bdi>
                        }
                        @if (r.row.fundNameAr; as fund) {
                          · {{ fund }}
                        }
                      </span>
                    </div>
                  </td>
                  <td data-label="التاريخ">{{ formatDateOnly(r.row.date) }}</td>
                  <td data-label="المبلغ" class="num"><span [class.frd-amount--in]="r.row.amount > 0" [class.frd-amount--out]="r.row.amount < 0" class="frd-amount">{{ money(r.row.amount) }}</span></td>
                  <td data-label="الرصيد بعدها" class="num" data-testid="movement-running">{{ money(r.row.running) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="hint" data-testid="account-movements">لا حركات على الحساب{{ from() || to() ? ' في هذه المدة' : ' بعد' }}.</p>
      }
    } @else {
      <div class="drawer-loading">جارٍ التحميل…</div>
    }
    @if (data(); as s) {
      <ams-pager class="record-pager" [page]="page()" [pageSize]="pageSize()" [totalCount]="s.totalCount" label="صفحات الحركات" (pageChanged)="setPage($event)" />
    }
    </section>
    </div>
    <app-opening-balance-dialog [row]="opening()" [accountNameAr]="data()?.nameAr ?? ''" (closed)="opening.set(null)" />
  `,
  styles: `
    .moves__tools {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: var(--s2) var(--s4);
      margin-block-end: var(--s3);
    }
    /* A number and a date fit under the name. */
    table:not(.ams-cards) .lines__name {
      min-width: 230px;
    }
    /* The pager stays in sight with the rows, and comes with the first of them: it keeps the height of the titles and a row over itself. */
    .table-wrap:has(+ .record-pager) {
      --with-it: calc(2 * var(--s8) + var(--s1));
      margin-block-end: calc(-1 * var(--with-it));
    }
    .table-wrap + .record-pager {
      margin-block-start: calc(2 * var(--s8) + var(--s1));
    }
  `,
  styleUrl: '../shared/finance.scss',
  host: { style: 'display: contents' },
})
export class AccountMovements {
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly opener = injectRecordOpener();
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;

  readonly accountId = input.required<string>();
  /** On the account's page this part scrolls, what stands over it too (the default slot), and its pager stays under it. */
  readonly onPage = input(false);
  /** A document opened from here changed something. */
  readonly changed = output<void>();

  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(PAGE_SIZE);
  protected readonly backwards = computed(() => !!this.from() && !!this.to() && this.from() > this.to());

  protected readonly statement = safeHttpResource<AccountStatement>(() => {
    if (this.backwards()) return undefined;
    const from = this.from() || FIRST_DAY;
    return {
      url: '/api/finance/reports/account-statement',
      params: { accountId: this.accountId(), from, to: this.to() || todayCairo(), page: this.page(), size: this.pageSize(), sort: '-date' },
    };
  });
  protected readonly data = computed(() => safeValue(this.statement));
  protected readonly errorMessage = computed(() => {
    const error = this.statement.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly opening = signal<AccountStatementRow | null>(null);
  protected readonly rows = computed(() =>
    (this.data()?.rows ?? []).map((row) => {
      const view = movementView(row);
      return {
        row,
        view,
        open: view.isOpening
          ? () => this.opening.set(row)
          : this.opener(view.documentId ? { kind: 'transaction', id: view.documentId } : null, () => this.documentChanged()),
      };
    }),
  );
  protected readonly reportQuery = computed(() => ({
    m: 'finance',
    r: 'account',
    accountId: this.accountId(),
    ...(this.from() ? { from: this.from() } : {}),
    ...(this.to() ? { to: this.to() } : {}),
  }));

  private destroyed = false;
  /** The document's window may outlive this one (it takes the account's place when the account was opened from a report). */
  private documentChanged(): void {
    if (!this.destroyed) this.changed.emit();
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    effect(() => {
      this.accountId();
      untracked(() => {
        this.from.set('');
        this.to.set('');
        this.page.set(1);
        this.opening.set(null);
      });
    });
  }

  /** Reads the movements again (the host, after a change). */
  reload(): void {
    this.statement.reload();
  }

  protected setFrom(value: string): void {
    this.from.set(value);
    this.page.set(1);
  }
  protected setTo(value: string): void {
    this.to.set(value);
    this.page.set(1);
  }
  protected setPage(change: { readonly page: number; readonly pageSize: number }): void {
    this.pageSize.set(change.pageSize);
    this.page.set(change.page);
  }
}
