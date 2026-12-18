import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import type { PartyPocket } from '@data/finance/models/party-account.model';
import { PartyAccountsApiService } from '@data/finance/party-accounts-api.service';
import { isMoney } from '@util/money';
import { ToastBus } from '@util/toast-bus';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { FREE_POCKET, pocketKey, pocketLabel } from './party-view';

/**
 * PTY P6 «نقل بين الجيوب» (`POST /api/finance/party-accounts/{id}/moves`, Finance.PartyAccounts.Move - the opener shows
 * the button only with it). One sponsor's money from one pocket to another: same fund = two rows, another fund = a
 * transfer posted at once (its number in the toast). More than the pocket can give → the server's sentence, plus
 * «المتاح» from the problem's `available` extension. The to-pockets are his other pockets plus «رصيد حر» in his
 * free fund.
 */
@Component({
  selector: 'app-party-move-window',
  imports: [AmsDialog, AmsField],
  template: `
    <ams-dialog
      [open]="open()"
      (openChange)="!$event && closed.emit()"
      title="نقل بين الجيوب"
      subtitle="أموال الكفيل نفسه فقط — لا تنتقل إلى كفيل آخر."
      size="md"
      saveLabel="نقل"
      [busy]="busy()"
      (saved)="save()"
      testId="party-move-window"
    >
      <div class="party-filters">
        <ams-field label="من الجيب" kind="select" [options]="fromOptions()" [value]="from()" (valueChange)="from.set($any($event))" data-testid="move-from" />
        <ams-field label="إلى الجيب" kind="select" [options]="toOptions()" [value]="to()" (valueChange)="to.set($any($event))" data-testid="move-to" />
        <ams-field label="المبلغ" kind="number" [value]="amount()" (valueChange)="amount.set($any($event) ?? '')" data-testid="move-amount" />
        <ams-field label="التاريخ" kind="date" [value]="date()" [maxDate]="today" (valueChange)="date.set($any($event) ?? '')" data-testid="move-date" />
      </div>
      @if (error(); as msg) {
        <p class="party-error" role="alert" data-testid="move-error">{{ msg }}</p>
      }
    </ams-dialog>
  `,
  styleUrl: './party-accounts.scss',
})
export class PartyMoveWindow {
  private readonly api = inject(PartyAccountsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = input(false);
  readonly accountId = input.required<string>();
  readonly pockets = input<readonly PartyPocket[]>([]);
  readonly freeFundId = input<string | null>(null);
  readonly freeFundNameAr = input<string | null>(null);
  readonly closed = output<void>();
  readonly moved = output<void>();

  protected readonly today = todayCairo();
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly amount = signal('');
  protected readonly date = signal(this.today);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  private readonly options = computed(() => {
    const list = this.pockets().map((p) => ({
      key: pocketKey(p.fundId, p.sponsorshipId),
      fundId: p.fundId,
      sponsorshipId: p.sponsorshipId,
      label: `${p.fundNameAr} — ${pocketLabel(p)}`,
      balance: p.balance,
    }));
    const free = this.freeFundId();
    if (free && !list.some((o) => o.key === pocketKey(free, null))) {
      list.push({ key: pocketKey(free, null), fundId: free, sponsorshipId: null, label: `${this.freeFundNameAr() ?? ''} — ${FREE_POCKET}`, balance: 0 });
    }
    return list;
  });
  protected readonly fromOptions = computed<readonly FieldOption[]>(() =>
    this.options().filter((o) => (o.balance ?? 0) > 0).map((o) => ({ value: o.key, label: `${o.label} (${money(o.balance)})` })),
  );
  protected readonly toOptions = computed<readonly FieldOption[]>(() =>
    this.options().filter((o) => o.key !== this.from()).map((o) => ({ value: o.key, label: o.label })),
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.from.set(this.fromOptions()[0]?.value ?? '');
        this.to.set('');
        this.amount.set('');
        this.date.set(this.today);
        this.error.set(null);
      });
    });
  }

  protected async save(): Promise<void> {
    const from = this.options().find((o) => o.key === this.from());
    const to = this.options().find((o) => o.key === this.to());
    const amount = Number(this.amount());
    if (!from || !to) {
      this.error.set('اختر الجيب المنقول منه والجيب المنقول إليه.');
      return;
    }
    if (!isMoney(amount, false)) {
      this.error.set('أدخل مبلغًا موجبًا بخانتين عشريتين على الأكثر.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const r = await firstValueFrom(this.api.move(this.accountId(), {
        fromFundId: from.fundId, fromSponsorshipId: from.sponsorshipId, toFundId: to.fundId, toSponsorshipId: to.sponsorshipId,
        amount, date: this.date() || null, fromAccountId: null, toAccountId: null,
      }));
      this.toast.show(r.transferNumber ? `نُقل المبلغ، وسُجّل التحويل ${r.transferNumber} بين الصندوقين.` : 'نُقل المبلغ بين الجيبين.', 'success');
      this.moved.emit();
    } catch (e) {
      const http = e as HttpErrorResponse;
      const available = (http.error as { available?: number } | null)?.available;
      const msg = this.errorDisplay.messageFor(http);
      this.error.set(typeof available === 'number' ? `${msg} المتاح: ${money(available)}` : msg);
    } finally {
      this.busy.set(false);
    }
  }
}
