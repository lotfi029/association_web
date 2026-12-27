import { afterNextRender, Component, computed, ElementRef, inject, input, type OnInit, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { money } from '@core/format/format';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import type { FundConsent } from '@data/finance/fund-short';
import { LoansApiService } from '@data/finance/loans-api.service';
import type { LoanAccountLookupItem } from '@data/finance/models/loan-setup.model';
import type { GuarantorInput, LoanDetail } from '@data/finance/models/loan.model';
import { enumOptions } from '@util/enum-labels';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { safeHttpResource } from '@util/safe-resource';
import { isMoney, safeValue } from '../../shared/finance-errors';
import { readGuarantor } from '../shared/guarantor';
import { injectLoanSetupHints } from '../shared/inject-loan-setup-hints';
import { liveWriteOff } from '../shared/loan-window';
import { LoanSetupHint } from '../start/loan-setup-hint';

export type LoanActionKind = 'payout' | 'edit' | 'opening' | 'contact' | 'writeoff' | 'reverse';

/** What the server keeps of a write-off's reason and its reversal's. */
const REASON_MAX = 500;

/**
 * One action of the loan's window, asked in the window itself in the place of the loan's content: paying out, the two edits,
 * a contact, the write-off and its reversal. It holds the fields; the window (`LoanDrawer`) holds the buttons, calls `send()`
 * and shows what the server says.
 */
@Component({
  selector: 'app-loan-action',
  imports: [AmsField, AmsFileDrop, LoanSetupHint],
  templateUrl: './loan-action.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss'],
})
export class LoanAction implements OnInit {
  private readonly api = inject(LoansApiService);
  private readonly store = inject(LoanSetupStore);
  protected readonly money = money;

  readonly kind = input.required<LoanActionKind>();
  readonly detail = input.required<LoanDetail>();
  /** The press runs: every field is off. */
  readonly busy = input(false);

  readonly saveLabel = computed(() => {
    const { loan } = this.detail();
    switch (this.kind()) {
      case 'payout':
        return `صرف ${money(loan.amount)}`;
      case 'writeoff':
        return `إعفاء من ${money(loan.figures.remaining)}`;
      case 'reverse':
        return 'عكس الإعفاء';
      default:
        return 'حفظ';
    }
  });

  // ─── payout ─────────────────────────────────────────────────────────────────────────────────
  private readonly accounts = safeHttpResource<readonly LoanAccountLookupItem[]>(() => (this.kind() === 'payout' ? '/api/finance/loans/lookups/accounts' : undefined));
  protected readonly accountOptions = computed<readonly FieldOption[]>(() => (safeValue(this.accounts) ?? []).map((a) => ({ value: a.id, label: `${a.nameAr} (${a.number})` })));
  /** LD-4 / C-9: an empty account picker shows the ① sentence from the readiness lines, never the access message. */
  protected readonly hints = injectLoanSetupHints();
  protected readonly accountEmpty = computed(() => this.accounts.hasValue() && this.accountOptions().length === 0);
  /** The payout is made already and waits for its account alone: its date and reference are on its document. */
  protected readonly waiting = computed(() => this.detail().loan.status === 'PayoutPending');
  protected readonly account = signal<string | null>(null);
  protected readonly payoutDate = signal(todayCairo());
  protected readonly reference = signal('');

  // ─── the two edits ──────────────────────────────────────────────────────────────────────────
  protected readonly projectOptions = computed<readonly FieldOption[]>(() => this.store.activeProjects().map((p) => ({ value: p.id, label: p.nameAr })));
  protected readonly project = signal<string | null>(null);
  protected readonly registration = signal('');
  protected readonly override = signal('');
  protected readonly guarantor = signal('');
  protected readonly guarantorNid = signal('');
  protected readonly guarantorPhone = signal('');
  protected readonly notes = signal('');
  // the opening figures (I-1): what was collected before the system, and its date
  protected readonly collected = signal('');
  protected readonly asOf = signal('');

  // ─── a contact ──────────────────────────────────────────────────────────────────────────────
  protected readonly reasonOptions = enumOptions('contactReason');
  protected readonly outcomeOptions = enumOptions('contactOutcome');
  protected readonly contactReason = signal<string | null>(null);
  protected readonly contactOutcome = signal<string | null>(null);
  protected readonly followUp = signal('');
  protected readonly contactNote = signal('');

  // ─── the write-off and its reversal ─────────────────────────────────────────────────────────
  protected readonly why = signal('');
  protected readonly file = signal<File | null>(null);

  private readonly fields = computed(() =>
    JSON.stringify([
      this.payoutDate(), this.reference(), this.project(), this.registration(), this.override(), this.guarantor(), this.guarantorNid(), this.guarantorPhone(), this.notes(),
      this.collected(), this.asOf(), this.contactReason(), this.contactOutcome(), this.followUp(), this.contactNote(), this.why(),
    ]),
  );
  /** What the payout was asked with. */
  readonly answers = computed(() => `${this.account()} ${this.fields()}`);
  private readonly blank = signal('');
  /** Something was typed or chosen (the only account of a list picks itself). */
  readonly dirty = computed(() => this.fields() !== this.blank() || this.file() !== null || (this.account() !== null && this.accountOptions().length > 1));

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // The menu that opened this is gone: the focus goes to the first field.
    afterNextRender(() => host.querySelector<HTMLElement>('input, select, textarea')?.focus());
  }

  ngOnInit(): void {
    if (this.kind() === 'edit' || this.kind() === 'opening') {
      void this.store.ensureLoaded();
      const d = this.detail();
      this.project.set(d.loan.projectId);
      this.registration.set(d.loan.registrationDate);
      this.override.set(d.loan.executionDateOverride ?? '');
      this.guarantor.set(d.loan.guarantorName ?? '');
      this.guarantorNid.set(d.loan.guarantorNationalId ?? '');
      this.guarantorPhone.set(d.loan.guarantorPhone ?? '');
      this.notes.set(d.notes ?? '');
      this.collected.set(String(d.openingCollected));
      this.asOf.set(d.openingAsOfDate ?? '');
    }
    this.blank.set(this.fields());
  }

  /** What stops the press before any call, or null. */
  problem(): string | null {
    switch (this.kind()) {
      case 'payout':
        return this.account() ? (this.waiting() || this.payoutDate() ? null : 'أدخل تاريخ الصرف.') : 'اختر الحساب الذي يُصرف منه القرض.';
      case 'edit':
      case 'opening':
        if (!this.project()) return 'اختر المشروع.';
        if (!this.registration()) return 'أدخل تاريخ التسجيل.';
        if (this.typedGuarantor().nameless) return 'ينقصه قبل الحفظ: اسم الضامن.';
        if (this.kind() === 'edit') return null;
        if (this.collected().trim() === '' || !isMoney(this.collectedAmount())) return 'أدخل ما تم تحصيله: مبلغ غير سالب بمنزلتين عشريتين على الأكثر (صفر إن لم يُحصّل شيء).';
        return this.asOf() ? null : 'أدخل «حتى تاريخ».';
      case 'contact':
        return this.contactReason() && this.contactOutcome() ? null : 'اختر سبب التواصل ونتيجته.';
      default: {
        const { length } = this.why().trim();
        if (!length) return this.kind() === 'writeoff' ? 'اكتب سبب الإعفاء.' : 'اكتب سبب العكس.';
        return length > REASON_MAX ? `السبب ${REASON_MAX} حرف على الأكثر، وكتبت ${length}.` : null;
      }
    }
  }

  /** Makes the call; answers with what to say once it is done. `consent`: the answer to a short loan fund. */
  async send(consent: FundConsent | null = null): Promise<string> {
    const { loan } = this.detail();
    switch (this.kind()) {
      case 'payout': {
        if (this.waiting()) {
          await firstValueFrom(this.api.postPayout(loan.id, this.account(), consent));
          return `صُرف القرض ورُحّل المستند ${this.detail().payoutNumber ?? ''}`.trim();
        }
        const doc = await firstValueFrom(this.api.payout(loan.id, { accountId: this.account()!, date: this.payoutDate(), method: null, reference: this.reference().trim() || null, consent }));
        return `صُرف القرض ورُحّل المستند ${doc.number}`;
      }
      case 'edit':
        await firstValueFrom(this.api.update(loan.id, this.edited()));
        return 'حُفظ القرض';
      case 'opening':
        await firstValueFrom(this.api.updateOpening(loan.id, { ...this.edited(), collectedToDate: this.collectedAmount(), asOfDate: this.asOf() }));
        return 'حُفظت البيانات الافتتاحية';
      case 'contact':
        await firstValueFrom(this.api.addContact(loan.id, { reason: this.contactReason()!, outcome: this.contactOutcome()!, followUpOn: this.followUp() || null, note: this.contactNote().trim() || null }));
        return 'سُجّل التواصل';
      case 'writeoff':
        await firstValueFrom(this.api.writeOff(loan.id, this.why().trim(), this.file()));
        return 'أُعفي المقترض من الباقي';
      case 'reverse':
        await firstValueFrom(this.api.reverseWriteOff(loan.id, liveWriteOff(this.detail())!.id, this.why().trim()));
        return 'عُكس الإعفاء، وعاد القرض كما كان';
    }
  }

  private collectedAmount(): number {
    return Number(this.collected().replace(/,/g, ''));
  }

  private typedGuarantor(): ReturnType<typeof readGuarantor> {
    return readGuarantor(this.guarantor(), this.guarantorNid(), this.guarantorPhone());
  }

  private edited(): { projectId: string; registrationDate: string; executionDateOverride: string | null; guarantor: GuarantorInput | null; notes: string | null } {
    return {
      projectId: this.project()!,
      registrationDate: this.registration(),
      executionDateOverride: this.override() || null,
      guarantor: this.typedGuarantor().guarantor,
      notes: this.notes().trim() || null,
    };
  }
}
