import { SponsorMonthApiService } from '@data/finance/sponsor-month-api.service';
import { formatMonth } from '@util/date';
import { currentMonthIso, monthField, monthIso } from './month/spm-shared';
import { Component, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { canOpen } from '@core/nav/ia';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { SponsorshipsApiService } from '@data/finance/sponsorships-api.service';
import type { AccountLookupItem } from '@data/finance/models/finance-lookup.model';
import type {
  InstallmentItem,
  SponsorSettingsItem,
  SponsorshipDetail,
  SponsorshipPaymentItem,
  SponsorshipRequest,
} from '@data/finance/models/sponsorship.model';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { AmsDate } from '@ui/date/date';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { NOT_IN_SCOPE, isMoney, safeValue } from '../shared/finance-errors';
import { errorCode, sponsorshipErrorMessage } from './sponsorship-errors';
import { SponsorshipForm, SponsorshipFormValue } from './sponsorship-form';
import {
  MONTH_STATUS,
  monthLegend,
  installmentPill as pillOf,
  installmentRemaining,
  monthStatus,
  monthTitle,
  periodText,
  periodicityLabel,
  round2,
  sponsorshipStatusPill,
} from './sponsorship-view';
import { safeHttpResource } from '@util/safe-resource';

const BASE_TABS: readonly DrawerTab[] = [
  { id: 'info', label: 'الكفالة' },
  { id: 'sch', label: 'جدول الشهور' },
  { id: 'pay', label: 'المدفوعات' },
];
const SETTINGS_TAB: DrawerTab = { id: 'sset', label: 'إعدادات الكافل' };

/** Payment methods a Cash / Bank account accepts (`TransactionRules.CheckPaymentMethod`; 409 `PaymentMethodMismatch` otherwise). */
const METHODS_BY_ACCOUNT: Readonly<Record<string, readonly string[]>> = {
  Cash: ['Cash', 'MobileWallet'],
  Bank: ['BankTransfer', 'Cheque', 'Card', 'MobileWallet'],
};

interface PaymentForm {
  amount: number | null;
  accountId: string;
  date: string;
  method: string;
  reference: string;
  notes: string;
}

/**
 * W10 (prototype v3.5 `fspn` drawer) — one sponsorship: `GET /api/finance/sponsorships/{id}` (`Finance.Sponsorships.View`;
 * 404 = «غير موجود أو خارج صناديقك»). Tabs:
 * - «الكفالة»: totals (expected / received / remaining / overdue / «مدفوع مقدمًا» — the API's one calculator, BS-A9 P1;
 *   pending), the terms («مفتوحة المدة» or the end date), grace, and the workflow by `…Manage` and status — Draft: edit /
 *   activate / cancel; Active: amend (amount + effective date, «جعلها مفتوحة المدة» on a closed-ended one), suspend from a
 *   date, complete, cancel; Suspended: resume, complete, cancel. Cancel and complete ask for a reason.
 * - «جدول الشهور» (BS-W5a, Detail.dc.html): a grid of month cards (name, date, paid / expected, status) with a legend, or the
 *   table view; each status from the API's `state`, amounts and `isOverdue` (`monthStatus` — lateness is never computed
 *   here).
 * - «المدفوعات»: the payments with their allocation (on installments, and the part beyond the schedule as plain income);
 *   «تسجيل دفعة» (`…RecordPayment`, Active or Suspended) creates a PendingApproval income and links to it (approvals with
 *   `Transactions.Approve`, the register with `Transactions.View`). No ceiling: the API allocates oldest first, then ahead.
 * - «إعدادات الكافل» (`…Manage` only — the read needs it): `GET/PUT /sponsors/{supplierId}/settings`; a 404 means one of
 *   the sponsor's sponsorships is outside the caller's funds (FIN-FIX-1 C2).
 * Every call is gated by permission and state here too, not only its button.
 */
@Component({
  selector: 'app-sponsorship-drawer',
  imports: [AmsButton, AmsDate, AmsDrawer, AmsField, AmsPill, AmsReasonDialog, RouterLink, SponsorshipForm],
  templateUrl: './sponsorship-drawer.html',
  styleUrls: ['../shared/finance.scss', './sponsorships.scss'],
})
export class SponsorshipDrawer {
  private readonly api = inject(SponsorshipsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly periodText = periodText;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly statusPill = sponsorshipStatusPill;
  protected readonly periodicityLabel = periodicityLabel;
  protected readonly installmentRemaining = installmentRemaining;
  protected readonly today = todayCairo();
  protected readonly installmentPill = (i: InstallmentItem) => pillOf(i, this.today);
  /** «شهور» (the cards) or «جدول» (the rows) — the table stays for long schedules. */
  protected readonly scheduleView = signal<'grid' | 'table'>('grid');
  protected readonly months = computed(() => {
    const d = safeValue(this.detail);
    if (!d) return [];
    return d.installments.map((i) => {
      const status = monthStatus(i, this.today);
      return { i, status, title: monthTitle(i, d), pill: MONTH_STATUS[status] };
    });
  });
  /** The legend: the statuses this schedule shows, in the prototype's order. */
  protected readonly legend = computed(() => monthLegend(this.months().map((m) => m.status)));

  readonly sponsorshipId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Sponsorships.Manage));
  protected readonly canRecord = computed(() => this.permissions.has(FinancePermissions.Sponsorships.RecordPayment));
  protected readonly canApprove = computed(() => this.permissions.has(FinancePermissions.Transactions.Approve));
  protected readonly canViewTransactions = computed(() => this.permissions.has(FinancePermissions.Transactions.View));
  protected readonly tabs = computed<readonly DrawerTab[]>(() => {
    // SPM: a Monthly row has no schedule (a converted one keeps its old installments, read-only).
    const d = safeValue(this.detail);
    const base = this.monthly() && (!d || d.installments.length === 0) ? BASE_TABS.filter((t) => t.id !== 'sch') : BASE_TABS;
    return this.canManage() ? [...base, SETTINGS_TAB] : base;
  });
  protected readonly activeTabId = signal('info');
  protected readonly busy = signal(false);
  /** FAM-W3 (V3): a family name is a link only when the caller may open the families page. */
  protected readonly canOpenFamily = computed(() => canOpen('/beneficiaries', (p) => this.permissions.has(p)));
  protected readonly error = signal<string | null>(null);
  protected readonly errorCode = signal<string | null>(null);
  protected readonly reasonDialog = viewChild.required(AmsReasonDialog);
  protected readonly reasonTitle = signal('');
  protected readonly reasonConfirm = signal('');

  protected readonly detail = safeHttpResource<SponsorshipDetail>(() => {
    const id = this.sponsorshipId();
    return id ? `/api/finance/sponsorships/${id}` : undefined;
  });
  // ─── SPM: the Monthly model (plan §4.3) ───────────────────────────────────────────────────
  private readonly monthApi = inject(SponsorMonthApiService);
  /** SPM: the detail read carries the monthly fields itself (`model`, monthly amount, months, need line). */
  protected readonly row = computed(() => safeValue(this.detail) ?? null);
  /** Model 2: month-based actions only; no legacy payment (the API answers 409 `Sponsorship.ModelMonthly`). */
  protected readonly monthly = computed(() => this.row()?.model === 2);
  protected readonly formatMonth = formatMonth;
  protected readonly monthField = monthField;
  protected readonly monthAmend = signal<{ amount: number | null; fromMonth: string | null }>({ amount: null, fromMonth: null });
  protected readonly pauseMonth = signal<string | null>(null);
  protected readonly resumeMonth = signal<string | null>(null);
  protected readonly lastMonth = signal<string | null>(null);

  protected async submitMonthAmend(): Promise<void> {
    const d = this.manageable('Active', 'Suspended');
    if (!d || !this.monthly()) return;
    const a = this.monthAmend();
    if (!isMoney(a.amount, false)) {
      this.error.set('أدخل مبلغًا أكبر من صفر.');
      return;
    }
    if (!a.fromMonth) {
      this.error.set('اختر الشهر.');
      return;
    }
    const amount = a.amount;
    const from = a.fromMonth;
    await this.run(() => firstValueFrom(this.monthApi.amend(d.id, amount, from)), `عُدّل المبلغ الشهري إلى ${money(amount)} من ${formatMonth(from)}.`);
  }

  protected async pauseMonthly(): Promise<void> {
    const d = this.manageable('Active');
    const from = this.pauseMonth();
    if (!d || !this.monthly()) return;
    if (!from) {
      this.error.set('اختر الشهر.');
      return;
    }
    await this.run(() => firstValueFrom(this.monthApi.pause(d.id, from)), `أُوقفت الكفالة مؤقتًا من ${formatMonth(from)}.`);
  }

  protected async resumeMonthly(): Promise<void> {
    const d = this.manageable('Suspended');
    const month = this.resumeMonth();
    if (!d || !this.monthly()) return;
    if (!month) {
      this.error.set('اختر الشهر.');
      return;
    }
    await this.run(() => firstValueFrom(this.monthApi.resume(d.id, month)), `استُؤنفت الكفالة من ${formatMonth(month)}.`);
  }

  protected async endMonthly(kind: 'end' | 'cancel'): Promise<void> {
    const d = this.manageable('Active', 'Suspended');
    const last = this.lastMonth();
    if (!d || !this.monthly()) return;
    if (!last) {
      this.error.set('اختر آخر شهر.');
      return;
    }
    this.reasonTitle.set(kind === 'end' ? 'إنهاء الكفالة' : 'إلغاء الكفالة');
    this.reasonConfirm.set(kind === 'end' ? 'إنهاء الكفالة' : 'إلغاء الكفالة');
    const reason = await this.reasonDialog().request();
    if (reason === null) return;
    await this.run(
      () => firstValueFrom(kind === 'end' ? this.monthApi.end(d.id, last, reason) : this.monthApi.cancel(d.id, last, reason)),
      kind === 'end' ? `انتهت الكفالة بعد ${formatMonth(last)}.` : `أُلغيت الكفالة بعد ${formatMonth(last)}.`,
    );
  }

  protected setMonthAmend(key: 'amount' | 'fromMonth', value: unknown): void {
    this.monthAmend.update((a) => ({ ...a, [key]: key === 'fromMonth' ? monthIso(value as string | null) : (value as number | null) }));
  }

  protected setMonthSignal(target: 'pause' | 'resume' | 'last', value: string | null): void {
    const iso = monthIso(value);
    (target === 'pause' ? this.pauseMonth : target === 'resume' ? this.resumeMonth : this.lastMonth).set(iso);
  }

  protected readonly detailError = computed(() => {
    const error = this.detail.error();
    return error ? sponsorshipErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly title = computed(() => {
    const d = safeValue(this.detail);
    if (d) return `${d.number} · ${d.sponsorNameAr}`;
    return this.detail.error() ? NOT_IN_SCOPE : '';
  });

  constructor() {
    effect(() => {
      this.sponsorshipId();
      untracked(() => {
        this.activeTabId.set('info');
        this.error.set(null);
        this.editing.set(false);
        this.lastPayment.set(null);
        this.paymentError.set(null);
        this.settingsError.set(null);
        this.waiveRemaining.set(false);
      });
    });
    // Seed the action forms from the loaded sponsorship.
    effect(() => {
      const d = safeValue(this.detail);
      if (!d) return;
      untracked(() => {
        this.amend.set({ amount: d.amount, effectiveDate: this.today < d.startDate ? d.startDate : this.today, makeOpenEnded: false });
        this.suspendFrom.set(this.today);
        this.monthAmend.set({ amount: d.amount, fromMonth: currentMonthIso() });
        this.pauseMonth.set(currentMonthIso());
        this.resumeMonth.set(currentMonthIso());
        this.lastMonth.set(currentMonthIso());
        // One period's amount; more is allowed (an advance), the API allocates it at approval.
        this.payment.update((p) => ({ ...p, amount: d.amount, date: this.today }));
      });
    });
    effect(() => {
      const s = safeValue(this.settings);
      if (!s) return;
      untracked(() => this.settingsForm.set({ graceDays: s.graceDays }));
    });
  }

  private reload(): void {
    this.detail.reload();
    this.changed.emit();
  }

  private async run(action: () => Promise<unknown>, success: string): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    this.errorCode.set(null);
    try {
      await action();
      this.toast.show(success, 'success');
      this.reload();
      return true;
    } catch (error: unknown) {
      this.error.set(sponsorshipErrorMessage(error, this.errorDisplay));
      this.errorCode.set(errorCode(error));
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  /** The loaded sponsorship when the caller may manage it and it is in one of `statuses` (the call's own gate). */
  private manageable(...statuses: readonly string[]): SponsorshipDetail | null {
    const d = safeValue(this.detail);
    return d && this.canManage() && statuses.includes(d.status) ? d : null;
  }

  // ─── Draft: edit, activate ────────────────────────────────────────────────────────────────
  protected readonly editing = signal(false);
  protected readonly editInitial = computed<SponsorshipFormValue | null>(() => {
    const d = safeValue(this.detail);
    if (!d) return null;
    return {
      sponsorId: d.sponsorSupplierId,
      sponsorLabel: d.sponsorNameAr,
      familyId: d.familyId,
      beneficiaryLabel: d.familyNameAr,
      fundId: d.fundId,
      categoryId: d.categoryId,
      amount: d.amount,
      preset: d.preset,
      intervalUnit: d.intervalUnit,
      intervalCount: d.intervalCount,
      startDate: d.startDate,
      endDate: d.endDate ?? '',
      purpose: d.purpose ?? '',
      notes: d.notes ?? '',
      beneficiaryId: d.member?.id ?? null,
      memberLabel: d.member ? `${d.member.fullNameAr} (${d.member.relationAr})` : null,
    };
  });

  protected async saveEdit(request: SponsorshipRequest): Promise<void> {
    const d = this.manageable('Draft');
    if (!d) return;
    const ok = await this.run(() => firstValueFrom(this.api.update(d.id, request)), 'حُفظت الكفالة.');
    if (ok) this.editing.set(false);
  }

  protected async activate(): Promise<void> {
    const d = this.manageable('Draft');
    if (!d) return;
    const ok = await this.run(() => firstValueFrom(this.api.activate(d.id)), 'فُعّلت الكفالة ووُلّد جدول الاستحقاقات.');
    if (ok) this.activeTabId.set('sch');
  }

  // ─── Active: amend, suspend ───────────────────────────────────────────────────────────────
  protected readonly amend = signal<{ amount: number | null; effectiveDate: string; makeOpenEnded: boolean }>({ amount: null, effectiveDate: '', makeOpenEnded: false });

  protected setAmend<K extends 'amount' | 'effectiveDate' | 'makeOpenEnded'>(key: K, value: { amount: number | null; effectiveDate: string; makeOpenEnded: boolean }[K]): void {
    this.amend.update((a) => ({ ...a, [key]: value }));
  }

  protected async submitAmend(): Promise<void> {
    const d = this.manageable('Active');
    if (!d) return;
    const a = this.amend();
    if (!isMoney(a.amount, false)) {
      this.error.set('المبلغ الجديد أكبر من صفر، بمنزلتين عشريتين على الأكثر.');
      return;
    }
    if (!a.effectiveDate || a.effectiveDate < d.startDate || (d.endDate !== null && a.effectiveDate > d.endDate)) {
      this.error.set('تاريخ السريان يجب أن يقع داخل مدة الكفالة.');
      return;
    }
    const amount = a.amount;
    // `makeOpenEnded` only on a closed-ended sponsorship (never the reverse — R4).
    const makeOpenEnded = a.makeOpenEnded && !d.isOpenEnded;
    await this.run(
      () => firstValueFrom(this.api.amend(d.id, { amount, effectiveDate: a.effectiveDate, ...(makeOpenEnded ? { makeOpenEnded: true } : {}) })),
      makeOpenEnded ? 'عُدّلت الأقساط القادمة وأصبحت الكفالة مفتوحة المدة.' : 'عُدّلت الأقساط القادمة غير المدفوعة.',
    );
  }

  protected readonly suspendFrom = signal('');

  protected async suspend(): Promise<void> {
    const d = this.manageable('Active');
    if (!d) return;
    if (!this.suspendFrom()) {
      this.error.set('اختر تاريخ بدء الإيقاف.');
      return;
    }
    await this.run(() => firstValueFrom(this.api.suspend(d.id, this.suspendFrom())), 'أُوقفت الكفالة — الأقساط من تاريخ الإيقاف غير مستحقة.');
  }

  protected async resume(): Promise<void> {
    const d = this.manageable('Suspended');
    if (!d) return;
    await this.run(() => firstValueFrom(this.api.resume(d.id)), 'استُؤنفت الكفالة.');
  }

  // ─── cancel / complete (a reason) ─────────────────────────────────────────────────────────
  protected readonly waiveRemaining = signal(false);

  protected async cancel(): Promise<void> {
    const d = this.manageable('Draft', 'Active', 'Suspended');
    if (!d) return;
    this.reasonTitle.set('إلغاء الكفالة');
    this.reasonConfirm.set('إلغاء الكفالة');
    const reason = await this.reasonDialog().request();
    if (reason === null) return;
    await this.run(() => firstValueFrom(this.api.cancel(d.id, reason)), 'أُلغيت الكفالة.');
  }

  protected async complete(): Promise<void> {
    const d = this.manageable('Active', 'Suspended');
    if (!d) return;
    this.reasonTitle.set('إنهاء الكفالة');
    this.reasonConfirm.set('إنهاء الكفالة');
    const reason = await this.reasonDialog().request();
    if (reason === null) return;
    await this.run(
      () => firstValueFrom(this.api.complete(d.id, { reason, waiveRemaining: this.waiveRemaining() })),
      'اكتملت الكفالة.',
    );
  }

  // ─── payments ─────────────────────────────────────────────────────────────────────────────
  protected readonly canPay = computed(() => {
    const d = safeValue(this.detail);
    return !!d && this.canRecord() && !this.monthly() && (d.status === 'Active' || d.status === 'Suspended');
  });
  protected readonly payment = signal<PaymentForm>({ amount: null, accountId: '', date: '', method: '', reference: '', notes: '' });
  protected readonly paymentError = signal<string | null>(null);
  protected readonly paying = signal(false);
  /** The payment just recorded: its id (for the link) and number (once the detail reloads). */
  protected readonly lastPayment = signal<{ readonly id: string; readonly amount: number } | null>(null);
  protected readonly lastPaymentNumber = computed(() => {
    const last = this.lastPayment();
    return last ? (safeValue(this.detail)?.payments.find((p) => p.transactionId === last.id)?.number ?? null) : null;
  });

  /** Narrows the account list: the lookup answers at most 50 rows (`FinanceLookups` `Take(50)`), so a fund with many
   * accounts needs a search (number or name). Debounced by the field's own change event. */
  protected readonly accountSearch = signal('');
  /** The sponsorship fund's active, in-scope accounts (`/lookups/accounts?fundId&search`) — loaded only for a payment form. */
  private readonly accounts = safeHttpResource<readonly AccountLookupItem[]>(() => {
    const d = safeValue(this.detail);
    if (!d || !this.canPay() || this.activeTabId() !== 'pay') return undefined;
    const params: Record<string, string> = { fundId: d.fundId };
    const search = this.accountSearch().trim();
    if (search) params['search'] = search;
    return { url: '/api/finance/lookups/accounts', params };
  });
  protected readonly accountOptions = computed<readonly FieldOption[]>(() =>
    (safeValue(this.accounts) ?? []).map((a) => ({ value: a.id, label: `${a.nameAr} — ${a.number} (${money(a.balance)})` })),
  );
  protected readonly methodOptions = computed<readonly FieldOption[]>(() => {
    const account = (safeValue(this.accounts) ?? []).find((a) => a.id === this.payment().accountId);
    const allowed = account ? (METHODS_BY_ACCOUNT[account.type] ?? []) : [];
    return [{ value: '', label: 'غير محدد' }, ...enumOptions('paymentMethod').filter((o) => allowed.includes(o.value))];
  });

  protected setPayment<K extends keyof PaymentForm>(key: K, value: PaymentForm[K]): void {
    this.payment.update((p) => ({ ...p, [key]: value, ...(key === 'accountId' ? { method: '' } : {}) }));
  }

  protected async recordPayment(): Promise<void> {
    const d = safeValue(this.detail);
    if (!d || !this.canPay()) return;
    const p = this.payment();
    const options = this.accountOptions();
    const accountId = options.some((o) => o.value === p.accountId) ? p.accountId : (options[0]?.value ?? '');
    if (!isMoney(p.amount, false)) {
      this.paymentError.set('مبلغ الدفعة أكبر من صفر، بمنزلتين عشريتين على الأكثر.');
      return;
    }
    if (!accountId) {
      this.paymentError.set('اختر حساب الاستلام من حسابات صندوق الكفالة.');
      return;
    }
    if (!p.date || p.date > this.today) {
      this.paymentError.set('تاريخ الدفعة مطلوب، ولا يكون في المستقبل.');
      return;
    }
    const amount = p.amount;
    this.paying.set(true);
    this.paymentError.set(null);
    try {
      const { id } = await firstValueFrom(
        this.api.recordPayment(d.id, {
          amount,
          date: p.date,
          accountId,
          paymentMethod: p.method || null,
          reference: p.reference.trim() || null,
          notes: p.notes.trim() || null,
        }),
      );
      this.lastPayment.set({ id, amount });
      this.toast.show('سُجّلت الدفعة إيرادًا بانتظار الاعتماد.', 'success');
      this.payment.update((x) => ({ ...x, reference: '', notes: '' }));
      this.reload();
    } catch (error: unknown) {
      this.paymentError.set(sponsorshipErrorMessage(error, this.errorDisplay));
      if (errorCode(error) === 'Sponsorship.InvalidTransition') this.reload();
    } finally {
      this.paying.set(false);
    }
  }

  protected allocationText(p: SponsorshipPaymentItem): string {
    if (p.status === 'PendingApproval' || p.status === 'Draft') return 'يُوزَّع عند الاعتماد';
    const parts: string[] = [];
    if (p.allocatedToInstallments > 0) parts.push(`على الشهور: ${money(p.allocatedToInstallments)}`);
    // Pre-BS-A5 history only: no new payment is ever split into credit.
    if (p.credit > 0) parts.push(`رصيد دائن سابق: ${money(p.credit)}`);
    // BS-A9: what is beyond the whole generated schedule stays plain income in the account.
    const outside = round2(p.amount - p.allocatedToInstallments - p.credit);
    if (p.status === 'Approved' && !p.reversedByTransactionId && outside > 0) parts.push(`خارج الجدول (إيراد): ${money(outside)}`);
    return parts.join('، ') || '—';
  }

  protected paymentPill(p: SponsorshipPaymentItem): { variant: 'success' | 'warning' | 'danger' | 'archived'; label: string } {
    const label = enumLabel('transactionStatus', p.status);
    switch (p.status) {
      case 'Approved':
        return { variant: 'success', label };
      case 'PendingApproval':
        return { variant: 'warning', label };
      case 'Rejected':
        return { variant: 'danger', label };
      default:
        return { variant: 'archived', label };
    }
  }

  // ─── sponsor settings (Manage) ────────────────────────────────────────────────────────────
  protected readonly settings = safeHttpResource<SponsorSettingsItem>(() => {
    const d = safeValue(this.detail);
    if (!d || !this.canManage() || this.activeTabId() !== 'sset') return undefined;
    return `/api/finance/sponsors/${d.sponsorSupplierId}/settings`;
  });
  protected readonly settingsLoadError = computed(() => {
    const error = this.settings.error();
    if (!error) return null;
    // FIN-FIX-1 C2: a sponsorship of this sponsor is outside the caller's funds → 404 (never a 403).
    return errorCode(error) === 'Sponsorship.NotFound' || (error as { status?: number }).status === 404
      ? 'إعدادات هذا الكافل غير متاحة لك: له كفالات في صناديق خارج صلاحيتك.'
      : sponsorshipErrorMessage(error, this.errorDisplay);
  });
  protected readonly settingsForm = signal<{ graceDays: number | null }>({ graceDays: 0 });
  protected readonly settingsError = signal<string | null>(null);
  protected readonly savingSettings = signal(false);

  protected async saveSettings(): Promise<void> {
    const d = safeValue(this.detail);
    const s = safeValue(this.settings);
    if (!d || !s || !this.canManage()) return;
    const f = this.settingsForm();
    const grace = f.graceDays;
    if (grace === null || !Number.isInteger(grace) || grace < 0 || grace > 365) {
      this.settingsError.set('أيام السماح عدد صحيح بين 0 و365.');
      return;
    }
    this.savingSettings.set(true);
    this.settingsError.set(null);
    try {
      await firstValueFrom(this.api.setSettings(d.sponsorSupplierId, { graceDays: grace }));
      this.toast.show('حُفظت إعدادات الكافل — تنطبق على كل كفالاته.', 'success');
      this.settings.reload();
      this.reload();
    } catch (error: unknown) {
      this.settingsError.set(sponsorshipErrorMessage(error, this.errorDisplay));
    } finally {
      this.savingSettings.set(false);
    }
  }
}
