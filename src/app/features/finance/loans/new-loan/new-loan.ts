import { afterNextRender, Component, computed, DestroyRef, effect, ElementRef, inject, Injector, input, output, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { BorrowersApiService } from '@data/finance/borrowers-api.service';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import { readFundShort } from '@data/finance/fund-short';
import { LoansApiService } from '@data/finance/loans-api.service';
import type { BorrowerDetail, LoanAccountLookupItem, LoanProductLookupItem, LoanSettings } from '@data/finance/models/loan-setup.model';
import type { PayoutRequest, RegisterLoanCommand } from '@data/finance/models/loan.model';
import { hasTabs } from '@util/apple-device';
import { addDays } from '@util/date';
import { isNationalId, nationalIdMessage } from '@util/national-id';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { isMoney, problemCode, safeValue } from '../../shared/finance-errors';
import { BorrowerEdit } from '../borrower/borrower-edit';
import { BorrowerPicker } from '../shared/borrower-picker';
import { readGuarantor } from '../shared/guarantor';
import { injectLoanSetupHints } from '../shared/inject-loan-setup-hints';
import { loanErrorMessage, takenBorrowerId, unanswered } from '../shared/loan-errors';
import { loanStatusPill, percent } from '../shared/loan-view';
import { LoanSetupHint } from '../start/loan-setup-hint';
import { LoanPress, type LoanPressResult } from './loan-press';
import { openingSchedule } from './opening-schedule';

/** A registered loan, and what its window says first when the payout did not go through. */
export interface NewLoanResult {
  readonly id: string;
  readonly notice: string | null;
  /** The refusal of a payout that waits, for the loan's window to ask about when it is a short fund. */
  readonly refusal: unknown;
}

/** What a registration sent, to find its loan when the answer was lost. */
interface Sent {
  readonly nationalId: string;
  readonly productId: string;
  readonly projectId: string;
  readonly registrationDate: string;
  /** The borrower's loans from before. */
  readonly before: readonly string[];
}

/**
 * «قرض جديد» (`Finance.Loans.Manage`) and «قرض قائم» (`mode = 'opening'`, `Finance.Loans.Setup`): one window at the side.
 * - The borrower first (`app-borrower-picker`). Found: the card with the loans (`GET /borrowers/{id}`), «قرض متزامن» when one
 *   is Active or PayoutPending, and a stopped borrower takes no loan. A national ID nobody has: the new-borrower fields.
 * - Then the terms: the funding type (read only), the project, the registration date. «المزيد من التفاصيل»: the execution
 *   date («فارغ = التسجيل + N يوم», N from `GET /loans/settings`), the guarantor, the notes.
 * - A new loan: the account and the payout's date. «تسجيل وصرف» registers and pays out in one press (`LoanPress`); «حفظ بلا
 *   صرف» registers, and leaves the payout waiting when an account is chosen. Once registered, the window gives way to the
 *   loan's own (`registered`), with the reason when the payout was refused: it is never registered a second time.
 * - An existing loan (I-1): what was collected before the system (`collectedToDate`, 0 … < net due, and `asOfDate`, from the
 *   execution date to today) with the installments as they will start (`openingSchedule`). No payout; it waits for «تفعيل القرض».
 * Codes: `Loan.NationalIdTaken` → that borrower is picked; `Loan.BorrowerInactive` → the borrower is read again.
 */
@Component({
  selector: 'app-new-loan',
  imports: [AmsButton, AmsField, AmsPill, AmsQuickCreate, BorrowerEdit, BorrowerPicker, LoanSetupHint, RouterLink],
  templateUrl: './new-loan.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss', './new-loan.scss'],
})
export class NewLoan {
  protected readonly hasTabs = hasTabs();
  private readonly loans = inject(LoansApiService);
  private readonly borrowers = inject(BorrowersApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly injector = inject(Injector);
  private readonly destroyed = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly store = inject(LoanSetupStore);
  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly loanStatusPill = loanStatusPill;

  readonly open = input(false);
  readonly mode = input<'new' | 'opening'>('new');
  readonly closed = output<void>();
  readonly registered = output<NewLoanResult>();

  protected readonly opening = computed(() => this.mode() === 'opening');
  protected readonly detailed = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly notice = viewChild<ElementRef<HTMLElement>>('notice');
  private readonly press = signal(this.newPress());
  protected readonly busy = computed(() => this.press().running());

  // ─── the borrower ───────────────────────────────────────────────────────────────────────────
  protected readonly typed = signal('');
  protected readonly nidMessage = computed(() => (/^\d+$/.test(this.typed()) && this.typed().length > 11 ? nationalIdMessage(this.typed()) : ''));
  protected readonly found = signal<BorrowerDetail | null>(null);
  /** The national ID nobody has: a new borrower's. */
  protected readonly newNid = signal<string | null>(null);
  protected readonly nobody = signal(false);
  protected readonly newName = signal('');
  protected readonly newPhone = signal('');
  protected readonly newCenter = signal<string | null>(null);
  protected readonly newVillage = signal<string | null>(null);
  protected readonly newNotes = signal('');
  protected readonly centerOptions = computed<readonly FieldOption[]>(() => this.store.activeCenters().map((c) => ({ value: c.id, label: c.nameAr })));
  protected readonly villageOptions = computed<readonly FieldOption[]>(() =>
    this.newCenter() ? this.store.villagesOf(this.newCenter(), true).map((v) => ({ value: v.id, label: v.nameAr })) : [],
  );
  /** LD-4 / W-4: an empty picker explains itself with the matching «ابدأ هنا» line (C-9) — shown once its list loaded. */
  protected readonly hints = injectLoanSetupHints();
  protected readonly placeEmpty = computed(() => this.store.loaded() && (this.centerOptions().length === 0 || (!!this.newCenter() && this.villageOptions().length === 0)));
  protected readonly projectEmpty = computed(() => this.store.loaded() && this.projectOptions().length === 0);
  /** A live loan (Active or PayoutPending) → this one is concurrent. */
  protected readonly concurrent = computed(() => (this.found()?.loans ?? []).some((l) => l.status === 'Active' || l.status === 'PayoutPending'));
  protected readonly borrowerName = computed(() => this.found()?.borrower.fullName ?? this.newName().trim());

  protected onTyping(text: string): void {
    this.typed.set(text);
    this.newNid.set(null);
    this.nobody.set(false);
    this.error.set(null);
  }

  protected onMissed(text: string): void {
    if (isNationalId(text)) this.newNid.set(text);
    else this.nobody.set(true);
  }

  private pickSeq = 0;
  protected async pick(id: string): Promise<void> {
    const seq = ++this.pickSeq;
    this.error.set(null);
    try {
      const read = await firstValueFrom(this.borrowers.get(id));
      if (seq !== this.pickSeq) return;
      this.found.set(read);
      this.newNid.set(null);
    } catch (error: unknown) {
      if (seq === this.pickSeq) this.error.set(loanErrorMessage(error, this.errorDisplay));
    }
  }

  /** «تغيير»: another borrower. */
  protected forget(): void {
    this.pickSeq++;
    this.found.set(null);
    this.onTyping('');
  }

  protected setCenter(value: string | null): void {
    this.newCenter.set(value);
    this.newVillage.set(null);
  }

  // «تعديل المستفيد» over this window, for a found borrower who is stopped
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Loans.Manage));
  protected readonly borrowerEdit = signal<string | null>(null);

  /** The found borrower was saved, stopped or started: read again, so the window goes on with what is true now. */
  protected async rereadFound(): Promise<void> {
    const id = this.found()?.borrower.id;
    if (!id) return;
    await this.pick(id);
    this.focusMain();
  }

  protected onBorrowerClosed(): void {
    this.borrowerEdit.set(null);
    this.focusMain();
  }

  /** The button that opened the window goes away once the borrower is active: the focus it would get back goes to the main one. */
  private focusMain(): void {
    afterNextRender(
      () => {
        if (this.borrowerEdit() || document.activeElement !== document.body) return;
        this.host.querySelector<HTMLElement>('[data-testid="quick-second"] button, [data-testid="dialog-save"] button')?.focus();
      },
      { injector: this.injector },
    );
  }

  // ─── the terms ──────────────────────────────────────────────────────────────────────────────
  private readonly products = safeHttpResource<readonly LoanProductLookupItem[]>(() => (this.open() ? '/api/finance/loans/lookups/products' : undefined));
  private readonly settings = safeHttpResource<LoanSettings>(() => (this.open() ? '/api/finance/loans/settings' : undefined));
  protected readonly productOptions = computed<readonly FieldOption[]>(() => (safeValue(this.products) ?? []).map((p) => ({ value: p.id, label: p.nameAr })));
  protected readonly projectOptions = computed<readonly FieldOption[]>(() => this.store.activeProjects().map((p) => ({ value: p.id, label: p.nameAr })));
  protected readonly productEmpty = computed(() => this.products.hasValue() && this.productOptions().length === 0);
  protected readonly productId = signal<string | null>(null);
  protected readonly projectId = signal<string | null>(null);
  protected readonly registrationDate = signal(todayCairo());
  protected readonly executionOverride = signal('');
  protected readonly guarantorName = signal('');
  protected readonly guarantorNid = signal('');
  protected readonly guarantorPhone = signal('');
  protected readonly notes = signal('');
  protected readonly product = computed(() => (safeValue(this.products) ?? []).find((p) => p.id === this.productId()) ?? null);
  protected readonly daysToExecution = computed(() => safeValue(this.settings)?.daysToExecution ?? 0);
  protected readonly executionDate = computed(() => this.executionOverride() || (this.registrationDate() ? addDays(this.registrationDate(), this.daysToExecution()) : ''));

  // ─── the payout of a new loan ───────────────────────────────────────────────────────────────
  protected readonly accounts = safeHttpResource<readonly LoanAccountLookupItem[]>(() => (this.open() && !this.opening() ? '/api/finance/loans/lookups/accounts' : undefined));
  protected readonly accountOptions = computed<readonly FieldOption[]>(() => (safeValue(this.accounts) ?? []).map((a) => ({ value: a.id, label: `${a.nameAr} (${a.number})` })));
  protected readonly accountEmpty = computed(() => this.accounts.hasValue() && this.accountOptions().length === 0);
  protected readonly payoutAccount = signal<string | null>(null);
  protected readonly payoutDate = signal(todayCairo());

  // ─── an existing loan: what was collected before the system (I-1) ───────────────────────────
  protected readonly collectedText = signal('');
  protected readonly asOfDate = signal(todayCairo());
  protected readonly collected = computed(() => Number(this.collectedText().replace(/,/g, '')));
  protected readonly collectedMessage = computed(() => {
    const p = this.product();
    const n = this.collected();
    if (this.collectedText().trim() === '' || !isMoney(n)) return 'أدخل مبلغًا غير سالب بمنزلتين عشريتين على الأكثر (صفر إن لم يُحصّل شيء).';
    if (p && n >= p.netDue) return `يجب أن يكون أقل من صافي المستحق (${money(p.netDue)}) — القرض المسدد بالكامل لا يُدخل.`;
    return '';
  });
  protected readonly asOfMessage = computed(() => {
    const d = this.asOfDate();
    if (!d) return 'أدخل التاريخ.';
    if (d > todayCairo()) return 'التاريخ لا يكون في المستقبل.';
    if (this.executionDate() && d < this.executionDate()) return `لا يسبق تاريخ التنفيذ (${formatDateOnly(this.executionDate())}).`;
    return '';
  });
  protected readonly preview = computed(() => {
    const p = this.product();
    return p && !this.collectedMessage() && !this.asOfMessage() ? openingSchedule(p.months, p.installment, p.lastInstallment, this.collected()) : [];
  });
  protected readonly previewPaidCount = computed(() => this.preview().filter((r) => r.paid >= r.amount).length);

  /** Something was typed or chosen. A list of one row picks it by itself, so that says nothing. */
  protected readonly dirty = computed(() => {
    const chosen = (value: string | null, options: readonly FieldOption[]): boolean => !!value && options.length > 1;
    const today = todayCairo();
    return (
      this.found() !== null ||
      [this.typed, this.newName, this.newPhone, this.newNotes, this.executionOverride, this.guarantorName, this.guarantorNid, this.guarantorPhone, this.notes, this.collectedText].some((s) => s().trim() !== '') ||
      [this.registrationDate, this.payoutDate, this.asOfDate].some((d) => d() !== today) ||
      chosen(this.productId(), this.productOptions()) ||
      chosen(this.projectId(), this.projectOptions()) ||
      chosen(this.payoutAccount(), this.accountOptions())
    );
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        void this.store.ensureLoaded();
        this.reset();
      });
    });
  }

  private reset(): void {
    this.press.set(this.newPress());
    this.borrowerEdit.set(null);
    this.forget();
    for (const s of [this.newName, this.newPhone, this.newNotes, this.executionOverride, this.guarantorName, this.guarantorNid, this.guarantorPhone, this.notes, this.collectedText]) s.set('');
    for (const s of [this.newCenter, this.newVillage, this.productId, this.projectId, this.payoutAccount]) s.set(null);
    for (const s of [this.registrationDate, this.payoutDate, this.asOfDate]) s.set(todayCairo());
  }

  // ─── one press ──────────────────────────────────────────────────────────────────────────────
  /** What stops the press before any call, or null. */
  private problem(pay: boolean): string | null {
    const f = this.found();
    if (f && !f.borrower.isActive) return 'المستفيد غير نشط ولا يأخذ قرضًا جديدًا.';
    const fresh = this.newNid() !== null;
    const missing = [
      !f && !fresh && 'المستفيد',
      fresh && !this.newName().trim() && 'الاسم',
      fresh && !this.newCenter() && 'المركز',
      fresh && !this.newVillage() && 'القرية',
      !this.product() && 'نوع التمويل',
      !this.projectId() && 'اسم المشروع',
      !this.registrationDate() && 'تاريخ التسجيل',
      pay && !this.payoutAccount() && 'الحساب',
      pay && !this.payoutDate() && 'تاريخ الصرف',
      this.typedGuarantor().nameless && 'اسم الضامن',
    ].filter((name) => typeof name === 'string' && name !== '');
    if (missing.length) return `ينقصه قبل ${pay ? 'الصرف' : 'التسجيل'}: ${missing.join('، ')}.`;
    if (!this.opening()) return null;
    if (this.collectedMessage()) return `ما تم تحصيله حتى الآن: ${this.collectedMessage()}`;
    return this.asOfMessage() ? `حتى تاريخ: ${this.asOfMessage()}` : null;
  }

  protected async send(pay: boolean): Promise<void> {
    const allowed = this.opening() ? this.permissions.has(FinancePermissions.Loans.Setup) : this.canManage();
    if (!allowed || this.busy()) return;
    const problem = this.problem(pay);
    this.error.set(problem);
    if (problem) {
      this.focusNotice();
      return;
    }
    const press = this.press();
    const result = await press.press({ pay, keep: !this.opening(), fields: JSON.stringify([this.command(), this.openingFigures()]) });
    if (!result || this.destroyed.destroyed || press !== this.press()) return;
    if (result.kind === 'failed') await this.notRegistered(result);
    else this.leaveTo(result);
  }

  private leaveTo(result: Exclude<LoanPressResult, { kind: 'failed' }>): void {
    if (result.kind === 'paid') this.toast.show(`صُرف القرض${this.payoutNumber ? ` ورُحّل المستند ${this.payoutNumber}` : ''}`, 'success');
    else if (result.kind === 'waiting') this.toast.show('سُجّل القرض، ومستند الصرف ينتظر الترحيل', 'success');
    else this.toast.show('سُجّل القرض', 'success');
    this.registered.emit({ id: result.id, notice: this.noticeOf(result), refusal: result.kind === 'refused' && result.waiting ? result.error : null });
  }

  private noticeOf(result: Exclude<LoanPressResult, { kind: 'failed' }>): string | null {
    if (result.kind === 'registered' && result.earlier) return 'سُجّل هذا القرض من محاولتك السابقة، بالبيانات التي كانت وقتها. راجعها قبل الصرف.';
    if (result.kind !== 'refused') return null;
    if (result.unsure) return 'سُجّل القرض، ثم انقطع الاتصال أثناء صرفه. ما تراه هنا هو حاله الآن.';
    if (result.waiting && readFundShort(result.error)) return 'سُجّل القرض، ولم يُصرف بعد.';
    const next = result.waiting ? 'مستند الصرف محفوظ وينتظر: اضغط «صرف القرض» بعد حل السبب.' : 'لم يُحفظ مستند للصرف.';
    return `سُجّل القرض ولم يُصرف: ${loanErrorMessage(result.error, this.errorDisplay)} ${next}`;
  }

  private async notRegistered({ error, unsure }: Extract<LoanPressResult, { kind: 'failed' }>): Promise<void> {
    const taken = takenBorrowerId(error);
    const borrower = taken ?? (problemCode(error) === 'Loan.BorrowerInactive' ? this.found()?.borrower.id : null);
    if (borrower) await this.pick(borrower);
    this.error.set(
      taken
        ? 'الرقم القومي مسجل لمستفيد آخر — اخترنا المستفيد المسجل.'
        : unsure
          ? 'انقطع الاتصال، ولا نعرف هل سُجّل القرض. اضغط مرة أخرى: نبحث عنه أولًا، ولن يُسجَّل مرتين.'
          : loanErrorMessage(error, this.errorDisplay),
    );
    this.focusNotice();
  }

  /** The pressed button was off while it ran, so the focus is nowhere: it goes to what happened. */
  private focusNotice(): void {
    afterNextRender(() => this.notice()?.nativeElement.focus(), { injector: this.injector });
  }

  // ─── its calls ──────────────────────────────────────────────────────────────────────────────
  private sent: Sent | null = null;
  private payoutNumber: string | null = null;

  private newPress(): LoanPress {
    this.sent = null;
    this.payoutNumber = null;
    return new LoanPress({
      register: () => this.register(),
      find: () => this.findSent(),
      payNow: async (id) => {
        this.payoutNumber = (await firstValueFrom(this.loans.payout(id, this.payout()))).number;
      },
      keepPayout: async (id) => {
        await firstValueFrom(this.loans.payout(id, { ...this.payout(), asDraft: true }));
      },
      postPayout: (id) => firstValueFrom(this.loans.postPayout(id, this.payoutAccount())),
      status: async (id) => (await firstValueFrom(this.loans.get(id))).loan.status,
      unanswered,
    });
  }

  private payout(): PayoutRequest {
    return { accountId: this.payoutAccount(), date: this.payoutDate() || null, method: null, reference: null };
  }

  private async register(): Promise<string> {
    const command = this.command();
    this.sent = {
      nationalId: this.found()?.borrower.nationalId ?? this.newNid() ?? '',
      productId: command.productId,
      projectId: command.projectId,
      registrationDate: command.registrationDate,
      before: (this.found()?.loans ?? []).map((l) => l.id),
    };
    const figures = this.openingFigures();
    const { id } = await firstValueFrom(figures ? this.loans.registerOpening({ ...command, ...figures }) : this.loans.register(command));
    return id;
  }

  private async findSent(): Promise<string | null> {
    const s = this.sent;
    if (!s) return null;
    const mine = await firstValueFrom(this.loans.list({ search: s.nationalId, productId: s.productId, projectId: s.projectId, createdByMe: true, page: 0, pageSize: 50 }));
    return (mine.body ?? []).find((l) => l.registrationDate === s.registrationDate && !s.before.includes(l.id))?.id ?? null;
  }

  private openingFigures(): { readonly collectedToDate: number; readonly asOfDate: string } | null {
    return this.opening() ? { collectedToDate: this.collected(), asOfDate: this.asOfDate() } : null;
  }

  private typedGuarantor(): ReturnType<typeof readGuarantor> {
    return readGuarantor(this.guarantorName(), this.guarantorNid(), this.guarantorPhone());
  }

  private command(): RegisterLoanCommand {
    const f = this.found();
    return {
      borrowerId: f ? f.borrower.id : null,
      newBorrower: f
        ? null
        : {
            fullName: this.newName().trim(),
            nationalId: this.newNid() ?? '',
            phone: this.newPhone().trim() || null,
            centerId: this.newCenter()!,
            villageId: this.newVillage()!,
            familyId: null,
            notes: this.newNotes().trim() || null,
          },
      productId: this.productId()!,
      projectId: this.projectId()!,
      registrationDate: this.registrationDate(),
      executionDateOverride: this.executionOverride() || null,
      guarantor: this.typedGuarantor().guarantor,
      notes: this.notes().trim() || null,
    };
  }
}
