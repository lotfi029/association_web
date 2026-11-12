import { Component, ElementRef, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom, of } from 'rxjs';
import { money } from '@core/format/format';
import type { SponsorMonthRow } from '@data/finance/models/sponsor-month.model';
import { SponsorMonthApiService } from '@data/finance/sponsor-month-api.service';
import { formatMonth } from '@util/date';
import { isMoney } from '@util/money';
import { ToastBus } from '@util/toast-bus';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { MSG, fieldOfError, monthField, monthIso, refocusAfterError, round2 } from './spm-shared';
import { safeRxResource } from '@util/safe-resource';

type Field = 'month' | 'amount';

/**
 * SPM (UI spec §5) «خصم من رصيد الكافل» (M1 sm): a month credit from the sponsor's balance -
 * `POST /api/finance/sponsors/{id}/apply-balance` (`Finance.Sponsorships.Manage`). The amount defaults to
 * min(balance, what the month can still take) and may not exceed either.
 */
@Component({
  selector: 'app-apply-balance-dialog',
  imports: [AmsDialog, AmsField],
  template: `
    <ams-dialog
      [(open)]="open"
      title="خصم من رصيد الكافل"
      [subtitle]="sponsor()?.nameAr ?? null"
      size="sm"
      saveLabel="خصم"
      [busy]="busy()"
      testId="spm-balance-dialog"
      (saved)="save()"
      (closed)="closed.emit()"
    >
      <div class="spm-form">
        <dl class="spm-summary">
          <div><dt>الرصيد</dt><dd class="num" [class.is-accent]="balance() > 0">{{ money(balance()) }}</dd></div>
          <div><dt>المتبقي لـ{{ monthText() }}</dt><dd class="num" [class.is-danger]="remaining() > 0">{{ money(remaining()) }}</dd></div>
        </dl>
        <ams-field label="الشهر *" kind="month" [value]="monthValue()" (valueChange)="pickMonth($any($event) ?? '')" [error]="errors()['month'] ?? null" data-testid="spm-bal-month" />
        <ams-field
          label="المبلغ *"
          kind="number"
          [step]="0.01"
          [minValue]="0"
          hint="لا يزيد على الرصيد ولا على المتبقي."
          [value]="$any(amount())"
          (valueChange)="setAmount($any($event))"
          [error]="errors()['amount'] ?? null"
          data-testid="spm-bal-amount"
        />
        @if (general(); as g) {
          <p class="inline-error" role="alert" data-testid="spm-bal-error">{{ g }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styleUrl: './spm-forms.scss',
})
export class ApplyBalanceDialog {
  private readonly api = inject(SponsorMonthApiService);
  private readonly toast = inject(ToastBus);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly money = money;

  readonly open = model(false);
  readonly sponsor = input<SponsorMonthRow | null>(null);
  readonly saved = output<void>();
  readonly closed = output<void>();

  protected readonly month = signal<string | null>(null);
  protected readonly amount = signal<number | null>(null);
  private readonly edited = signal(false);
  protected readonly errors = signal<Partial<Record<Field, string>>>({});
  protected readonly general = signal<string | null>(null);
  protected readonly busy = signal(false);

  private readonly detail = safeRxResource({
    params: () => {
      const s = this.sponsor();
      const month = this.month();
      return this.open() && s && month && month !== s.month ? { id: s.supplierId, month } : null;
    },
    stream: ({ params }) => (params ? this.api.sponsorMonth(params.id, params.month) : of(null)),
  });
  private readonly row = computed(() => {
    const s = this.sponsor();
    if (!s) return null;
    if (!this.month() || this.month() === s.month) return s;
    return this.detail.hasValue() ? (this.detail.value()?.sponsor ?? null) : null;
  });
  protected readonly balance = computed(() => this.sponsor()?.balance ?? 0);
  protected readonly remaining = computed(() => Math.max(0, this.row()?.available ?? 0));
  protected readonly limit = computed(() => round2(Math.min(Math.max(0, this.balance()), this.remaining())));
  protected readonly monthValue = computed(() => monthField(this.month()));
  protected readonly monthText = computed(() => formatMonth(this.month()));

  constructor() {
    effect(() => {
      const isOpen = this.open();
      untracked(() => {
        if (!isOpen) return;
        this.month.set(this.sponsor()?.month ?? null);
        this.edited.set(false);
        this.amount.set(null);
        this.errors.set({});
        this.general.set(null);
      });
    });
    effect(() => {
      const limit = this.limit();
      untracked(() => {
        if (!this.edited()) this.amount.set(limit > 0 ? limit : null);
      });
    });
  }

  protected pickMonth(v: string): void {
    this.month.set(monthIso(v));
    this.edited.set(false);
    if (this.errors().month) this.errors.update((e) => ({ ...e, month: undefined }));
  }

  protected setAmount(v: number | null): void {
    this.amount.set(v);
    this.edited.set(true);
    if (this.errors().amount) this.errors.update((e) => ({ ...e, amount: undefined }));
  }

  protected async save(): Promise<void> {
    const s = this.sponsor();
    if (!s || this.busy()) return;
    this.general.set(null);
    const e: Partial<Record<Field, string>> = {};
    const month = this.month();
    const a = this.amount();
    if (!month) e.month = MSG.month;
    if (a === null || a <= 0) e.amount = MSG.positive;
    else if (!isMoney(a)) e.amount = MSG.cents;
    else if (a > this.limit()) e.amount = MSG.between(this.limit());
    this.errors.set(e);
    if (Object.keys(e).length || !month || a === null) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.applyBalance(s.supplierId, { month, amount: a }));
      this.toast.show(`تم خصم ${money(a)} من الرصيد لشهر ${formatMonth(month)}`, 'success');
      this.open.set(false);
      this.saved.emit();
    } catch (error: unknown) {
      const { field, message } = fieldOfError(
        error,
        {
          'Sponsorship.AmountExceedsBalance': 'amount',
          'Sponsorship.AmountExceedsRemaining': 'amount',
          'Sponsorship.MonthBeforeStart': 'month',
        },
        { amount: 'amount', month: 'month' },
      );
      if (field) this.errors.set({ [field]: message });
      else this.general.set(message);
      refocusAfterError(this.host);
    } finally {
      this.busy.set(false);
    }
  }
}
