import { Component, ElementRef, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom, of } from 'rxjs';
import { money } from '@core/format/format';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type { SponsorMonthRow, SponsorPaymentResult } from '@data/finance/models/sponsor-month.model';
import { SponsorMonthApiService } from '@data/finance/sponsor-month-api.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { formatMonth, todayCairo } from '@util/date';
import { isMoney } from '@util/money';
import { ToastBus } from '@util/toast-bus';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { MSG, fieldOfError, monthField, monthIso, refocusAfterError, round2 } from './spm-shared';
import { safeRxResource } from '@util/safe-resource';

/** Payment methods per account type (`TransactionRules.CheckPaymentMethod`), with the spec's words. */
const METHODS: Readonly<Record<string, readonly FieldOption[]>> = {
  Cash: [{ value: 'Cash', label: 'نقدي' }],
  Bank: [
    { value: 'BankTransfer', label: 'تحويل بنكي' },
    { value: 'Cheque', label: 'شيك' },
  ],
};
const ALL_METHODS: readonly FieldOption[] = [...METHODS['Cash'], ...METHODS['Bank']];

type Field = 'sponsor' | 'amount' | 'date' | 'account' | 'month' | 'monthAmount';

/**
 * SPM (UI spec §5) «تسجيل دفعة من كافل» (M1 md): one income transaction from the sponsor (PendingApproval, the existing
 * workflow) plus 0–1 month credit - `POST /api/finance/sponsors/{id}/payments` (`Finance.Sponsorships.RecordPayment`).
 * The month part defaults to min(payment, what the month can still take: `available` = required − counted − pending, M3)
 * and the rest goes to the sponsor's balance; nothing is spread over months automatically.
 */
@Component({
  selector: 'app-sponsor-payment-dialog',
  imports: [AmsDialog, AmsField, AmsSupplierLookupPicker],
  template: `
    <ams-dialog
      [(open)]="open"
      title="تسجيل دفعة من كافل"
      [subtitle]="sponsorName()"
      size="md"
      saveLabel="حفظ الدفعة"
      [busy]="busy()"
      testId="spm-payment-dialog"
      (saved)="save()"
      (closed)="closed.emit()"
    >
      <div class="spm-form">
        <div [attr.data-field]="'sponsor'">
          <ams-supplier-lookup-picker
            label="الكافل *"
            hint="متبرع فرد أو مؤسسة — المورد لا يكون كافلًا"
            placeholder="ابحث عن كافل…"
            type="Donor"
            [search]="searchSuppliers"
            [selectedLabel]="sponsorName()"
            [value]="sponsorId()"
            (valueChange)="pickSponsor($event)"
          />
          @if (errors()['sponsor']; as e) {
            <p class="inline-error" data-field-error>{{ e }}</p>
          }
        </div>
        @if (loadProblem(); as problem) {
          <p class="inline-error" role="alert" data-testid="spm-pay-load-error">
            {{ problem }}
            <button type="button" class="linklike" (click)="retryLoad()">إعادة المحاولة</button>
          </p>
        }
        @if (row(); as r) {
          <dl class="spm-summary" data-testid="spm-payment-summary">
            <div><dt>شهر الكافل</dt><dd>{{ r.monthAr }}</dd></div>
            <div><dt>المطلوب</dt><dd class="num">{{ money(r.required) }}</dd></div>
            <div><dt>المتبقي لـ{{ r.monthAr }}</dt><dd class="num" [class.is-danger]="r.remaining > 0">{{ money(r.remaining) }}</dd></div>
            <div><dt>الرصيد الحالي</dt><dd class="num" [class.is-accent]="r.balance > 0">{{ money(r.balance) }}</dd></div>
          </dl>
        }
        <div class="spm-grid">
          <ams-field label="المبلغ المدفوع *" kind="number" placeholder="أي مبلغ" [step]="0.01" [minValue]="0" [value]="$any(amount())" (valueChange)="setAmount($any($event))" [error]="errors()['amount'] ?? null" data-testid="spm-pay-amount" />
          <ams-field label="التاريخ *" kind="date" [maxDate]="today" [value]="date()" (valueChange)="date.set($any($event) ?? '')" [error]="errors()['date'] ?? null" data-testid="spm-pay-date" />
          <ams-field label="الحساب *" kind="select" [options]="accountOptions()" [value]="accountId()" (valueChange)="pickAccount($any($event) ?? '')" [error]="errors()['account'] ?? null" data-testid="spm-pay-account" />
          <ams-field label="طريقة الدفع" kind="select" [optional]="true" emptyLabel="غير محدد" [options]="methodOptions()" [value]="method()" (valueChange)="method.set($any($event) ?? '')" />
          <ams-field label="المرجع" [value]="reference()" (valueChange)="reference.set($any($event) ?? '')" />
          <ams-field label="يُحسب لشهر *" kind="month" [value]="monthValue()" (valueChange)="pickMonth($any($event) ?? '')" [error]="errors()['month'] ?? null" data-testid="spm-pay-month" />
        </div>
        <ams-field
          label="المبلغ المحسوب للشهر *"
          kind="number"
          [step]="0.01"
          [minValue]="0"
          [hint]="'الافتراضي: الأقل من المدفوع والمتبقي (' + money(defaultMonthAmount()) + ').'"
          [value]="$any(monthAmount())"
          (valueChange)="setMonthAmount($any($event))"
          [error]="errors()['monthAmount'] ?? null"
          data-testid="spm-pay-month-amount"
        />
        <p class="spm-live" data-testid="spm-pay-live">
          يُحسب لـ{{ monthText() }}: <b class="num">{{ money(monthPart()) }}</b> · يُضاف للرصيد: <b class="num is-accent">{{ money(balancePart()) }}</b>
        </p>
        <p class="hint">لا يُوزَّع الرصيد على الأشهر تلقائيًا. استخدم «خصم من الرصيد» متى أردت. تُحتسب الدفعة بعد اعتماد الحركة المالية.</p>
        @if (general(); as g) {
          <p class="inline-error" role="alert" data-testid="spm-pay-error">{{ g }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styleUrl: './spm-forms.scss',
})
export class SponsorPaymentDialog {
  private readonly api = inject(SponsorMonthApiService);
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly fundScope = inject(FundScopeStore);
  private readonly toast = inject(ToastBus);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly money = money;
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;
  protected readonly today = todayCairo();

  readonly open = model(false);
  /** The sponsor's row (its shown month) when opened from a card; null = the user picks the sponsor. */
  readonly sponsor = input<SponsorMonthRow | null>(null);
  readonly saved = output<SponsorPaymentResult>();
  readonly closed = output<void>();

  protected readonly sponsorId = signal<string | null>(null);
  protected readonly amount = signal<number | null>(null);
  protected readonly date = signal('');
  protected readonly accountId = signal('');
  protected readonly method = signal('');
  protected readonly reference = signal('');
  /** `YYYY-MM-01`, or null = the sponsor's shown month (the first read fills it). */
  protected readonly month = signal<string | null>(null);
  protected readonly monthAmount = signal<number | null>(null);
  private readonly monthAmountEdited = signal(false);
  protected readonly errors = signal<Partial<Record<Field, string>>>({});
  protected readonly general = signal<string | null>(null);
  protected readonly busy = signal(false);

  /** The sponsor in the chosen month (`GET /sponsors/{id}/month?month`): its required / remaining / available / balance. */
  private readonly detail = safeRxResource({
    params: () => (this.open() && this.sponsorId() ? { id: this.sponsorId()!, month: this.month() } : null),
    stream: ({ params }) => (params ? this.api.sponsorMonth(params.id, params.month) : of(null)),
  });
  protected readonly row = computed<SponsorMonthRow | null>(() => {
    const loaded = this.detail.hasValue() ? (this.detail.value()?.sponsor ?? null) : null;
    return loaded ?? this.presetRow();
  });
  private readonly presetRow = computed(() => {
    const s = this.sponsor();
    return s && s.supplierId === this.sponsorId() && (!this.month() || this.month() === s.month) ? s : null;
  });
  protected readonly sponsorName = computed(() => {
    const id = this.sponsorId();
    if (!id) return null;
    return this.row()?.nameAr ?? this.referenceStore.suppliers().get(id)?.nameAr ?? 'جارٍ التحميل…';
  });
  protected readonly monthValue = computed(() => monthField(this.month() ?? this.row()?.month));
  protected readonly monthText = computed(() => formatMonth(this.month() ?? this.row()?.month));
  /** What the month can still take (M3). */
  private readonly available = computed(() => Math.max(0, this.row()?.available ?? 0));
  protected readonly defaultMonthAmount = computed(() => round2(Math.min(Math.max(0, this.amount() ?? 0), this.available())));
  protected readonly monthPart = computed(() => Math.max(0, this.monthAmount() ?? 0));
  protected readonly balancePart = computed(() => round2(Math.max(0, (this.amount() ?? 0) - this.monthPart())));

  private readonly accounts = safeRxResource({
    params: () => (this.open() ? { fundId: this.fundScope.fundIdParam() } : null),
    stream: ({ params }) => (params ? this.lookups.accounts({ fundId: params.fundId }) : of([])),
  });
  protected readonly accountOptions = computed<readonly FieldOption[]>(() =>
    (this.accounts.hasValue() ? this.accounts.value() : []).map((a) => ({ value: a.id, label: `${a.nameAr} — ${a.number} (${a.fundNameAr})` })),
  );
  protected readonly methodOptions = computed<readonly FieldOption[]>(() => {
    const acc = (this.accounts.hasValue() ? this.accounts.value() : []).find((a) => a.id === this.accountId());
    return acc ? (METHODS[acc.type] ?? ALL_METHODS) : ALL_METHODS;
  });

  /** RVF-LOW (W8): a failed read of the month or of the accounts is said, with a retry - never a silent 0 or empty list. */
  protected readonly loadProblem = computed<string | null>(() => {
    const month = this.detail.status() === 'error';
    const accounts = this.accounts.status() === 'error';
    if (month && accounts) return 'تعذّر تحميل بيانات الشهر والحسابات.';
    if (month) return 'تعذّر تحميل بيانات الشهر.';
    if (accounts) return 'تعذّر تحميل الحسابات.';
    return null;
  });
  protected retryLoad(): void {
    if (this.detail.status() === 'error') this.detail.reload();
    if (this.accounts.status() === 'error') this.accounts.reload();
  }

  constructor() {
    this.fundScope.ensureLoaded();
    // A fresh form per opening, the sponsor preset from the card.
    effect(() => {
      const isOpen = this.open();
      untracked(() => {
        if (!isOpen) return;
        const s = this.sponsor();
        this.sponsorId.set(s?.supplierId ?? null);
        this.month.set(s?.month ?? null);
        this.amount.set(null);
        this.date.set(this.today);
        this.accountId.set('');
        this.method.set('');
        this.reference.set('');
        this.monthAmount.set(null);
        this.monthAmountEdited.set(false);
        this.errors.set({});
        this.general.set(null);
      });
    });
    // The month part follows the default until the user types their own.
    effect(() => {
      const d = this.defaultMonthAmount();
      untracked(() => {
        if (!this.monthAmountEdited()) this.monthAmount.set(this.amount() === null ? null : d);
      });
    });
  }

  protected pickSponsor(id: string | null): void {
    this.sponsorId.set(id);
    this.month.set(null);
    if (id) this.referenceStore.resolveSuppliers([id]);
    this.clear('sponsor');
  }

  protected setAmount(v: number | null): void {
    this.amount.set(v);
    this.clear('amount');
  }

  protected setMonthAmount(v: number | null): void {
    this.monthAmount.set(v);
    this.monthAmountEdited.set(true);
    this.clear('monthAmount');
  }

  protected pickMonth(v: string): void {
    this.month.set(monthIso(v));
    this.monthAmountEdited.set(false);
    this.clear('month');
  }

  protected pickAccount(id: string): void {
    this.accountId.set(id);
    this.method.set('');
    this.clear('account');
  }

  private clear(f: Field): void {
    if (this.errors()[f]) this.errors.update((e) => ({ ...e, [f]: undefined }));
  }

  private validate(): Partial<Record<Field, string>> {
    const e: Partial<Record<Field, string>> = {};
    if (!this.sponsorId()) e.sponsor = MSG.sponsor;
    const a = this.amount();
    if (a === null) e.amount = MSG.paid;
    else if (a <= 0) e.amount = MSG.positive;
    else if (!isMoney(a)) e.amount = MSG.cents;
    if (!this.date()) e.date = MSG.date;
    else if (this.date() > this.today) e.date = MSG.futureDate;
    if (!this.accountId()) e.account = MSG.account;
    const mAmt = this.monthAmount() ?? 0;
    const monthIsoValue = this.month() ?? this.row()?.month ?? null;
    if (mAmt > 0 && !monthIsoValue) e.month = MSG.month;
    if (mAmt < 0) e.monthAmount = MSG.positive;
    else if (!isMoney(mAmt)) e.monthAmount = MSG.cents;
    else if (a !== null && mAmt > a) e.monthAmount = MSG.notAbovePaid;
    else if (mAmt > this.available()) e.monthAmount = MSG.notAboveRemaining(this.available());
    return e;
  }

  protected async save(): Promise<void> {
    if (this.busy()) return;
    this.general.set(null);
    if (this.loadProblem()) {
      this.general.set('أعد تحميل البيانات أولًا: لا تُحفظ دفعة على بيانات لم تُقرأ.');
      return;
    }
    const e = this.validate();
    this.errors.set(e);
    if (Object.keys(e).length) return;
    const supplierId = this.sponsorId()!;
    const amount = this.amount()!;
    const monthAmount = this.monthAmount() ?? 0;
    const month = monthAmount > 0 ? (this.month() ?? this.row()?.month ?? null) : null;
    this.busy.set(true);
    try {
      const result = await firstValueFrom(
        this.api.recordPayment(supplierId, {
          amount,
          date: this.date(),
          accountId: this.accountId(),
          paymentMethod: this.method() || null,
          reference: this.reference().trim() || null,
          notes: null,
          month,
          monthAmount,
        }),
      );
      this.toast.show(`تم تسجيل ${money(amount)}: ${money(monthAmount)} لشهر ${formatMonth(month ?? this.row()?.month)} و${money(round2(amount - monthAmount))} للرصيد`, 'success');
      this.open.set(false);
      this.saved.emit(result);
    } catch (error: unknown) {
      const { field, message } = fieldOfError(
        error,
        {
          'Sponsorship.AmountExceedsRemaining': 'monthAmount',
          'Sponsorship.AmountExceedsPayment': 'monthAmount',
          'Finance.FutureDate': 'date',
          'Finance.AccountInactive': 'account',
          'Finance.AccountNotFound': 'account',
          'Finance.FundInactive': 'account',
          'Sponsorship.SponsorNotDonor': 'sponsor',
          'Sponsorship.SponsorInactive': 'sponsor',
          'Sponsorship.SponsorNotFound': 'sponsor',
          'Sponsorship.MonthBeforeStart': 'month',
        },
        { amount: 'amount', monthAmount: 'monthAmount', month: 'month', accountId: 'account', date: 'date', supplierId: 'sponsor' },
      );
      if (field) this.errors.set({ [field]: message });
      else this.general.set(message);
      refocusAfterError(this.host);
    } finally {
      this.busy.set(false);
    }
  }
}
