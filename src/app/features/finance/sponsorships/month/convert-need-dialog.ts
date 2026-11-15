import { Component, ElementRef, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom, map, of } from 'rxjs';
import { money } from '@core/format/format';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type { CreatedSponsorship, FamilySponsorshipLine } from '@data/finance/models/sponsor-month.model';
import { SponsorMonthApiService } from '@data/finance/sponsor-month-api.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { isMoney } from '@util/money';
import { ToastBus } from '@util/toast-bus';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { MSG, currentMonthIso, fieldOfError, monthField, monthIso, refocusAfterError, round2 } from './spm-shared';
import { safeRxResource } from '@util/safe-resource';
import { AmsRovingRadio } from '@ui/roving/roving-radio';

/** Which need line to turn into a sponsorship (the waiting table's row, or `?convert=<lineId>&familyId=`). */
export interface ConvertTarget {
  readonly lineId: string;
  readonly familyId: string;
  readonly familyNameAr?: string | null;
}

type AmountOption = 'uncovered' | 'need' | 'other';
type Field = 'sponsor' | 'amount' | 'person' | 'fund' | 'startMonth' | 'endMonth';

/**
 * SPM (UI spec §5) «تحويل إلى كفالة» (M1 md): an Active monthly sponsorship (model 2) linked to one need line -
 * `POST /api/finance/sponsorships` (`Finance.Sponsorships.Manage`). Nothing changes by itself: no schedule, and the line
 * becomes «مكفول» only when the user leaves «تعليم البند «مكفول»» ticked (`markNeedSponsored`).
 */
@Component({
  selector: 'app-convert-need-dialog',
  imports: [AmsRovingRadio, AmsDialog, AmsField, AmsSupplierLookupPicker],
  template: `
    <ams-dialog
      [(open)]="open"
      title="تحويل إلى كفالة"
      [subtitle]="subtitle()"
      size="md"
      saveLabel="حفظ الكفالة"
      [busy]="busy()"
      testId="spm-convert-dialog"
      (saved)="save()"
      (closed)="closed.emit()"
    >
      <div class="spm-form">
        @if (line(); as l) {
          <dl class="spm-summary" data-testid="spm-convert-summary">
            <div><dt>المستفيد</dt><dd>{{ familyName() }}</dd></div>
            <div><dt>مبلغ الاحتياج</dt><dd class="num">{{ money(l.needAmount) }}</dd></div>
            <div><dt>المغطّى حاليًا</dt><dd class="num is-ok">{{ money(l.covered) }}</dd></div>
            <div><dt>غير مغطّى</dt><dd class="num" [class.is-danger]="l.uncovered > 0">{{ money(l.uncovered) }}</dd></div>
          </dl>
        } @else if (lineMissing()) {
          <p class="inline-error" role="alert">البند غير موجود أو أُغلق.</p>
        } @else {
          <p class="hint">جارٍ التحميل…</p>
        }
        <div>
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
        <fieldset class="spm-fieldset" data-testid="spm-convert-amount">
          <legend class="spm-legend">المبلغ الشهري *</legend>
          <div class="spm-options" role="radiogroup" amsRovingRadio aria-label="المبلغ الشهري">
            @for (o of amountOptions(); track o.key) {
              <button type="button" role="radio" class="spm-option" [class.is-on]="amountOption() === o.key" [attr.aria-checked]="amountOption() === o.key" [attr.data-option]="o.key" (click)="pickAmountOption(o.key)">
                <span class="spm-option__head">{{ o.label }}</span>
                @if (o.value !== null) {
                  <span class="spm-option__meta num">{{ money(o.value) }}</span>
                }
              </button>
            }
          </div>
          @if (amountOption() === 'other') {
            <ams-field label="مبلغ آخر" kind="number" [step]="0.01" [minValue]="0" [value]="$any(otherAmount())" (valueChange)="setOther($any($event))" [error]="errors()['amount'] ?? null" data-testid="spm-convert-other" />
          } @else if (errors()['amount']; as e) {
            <p class="inline-error" data-field-error>{{ e }}</p>
          }
        </fieldset>
        <div class="spm-grid">
          <ams-field label="الفرد" kind="select" [optional]="true" emptyLabel="كل الأسرة" [options]="memberOptions()" [value]="personId()" (valueChange)="setPerson($any($event))" [error]="errors()['person'] ?? null" />
          @if (fundScope.canRead()) {
            <ams-field label="الصندوق *" kind="select" [options]="fundOptions()" [value]="fundId()" (valueChange)="setFund($any($event) ?? '')" [error]="errors()['fund'] ?? null" />
          }
          <ams-field label="من شهر *" kind="month" [value]="monthField(startMonth())" (valueChange)="setStart($any($event))" [error]="errors()['startMonth'] ?? null" data-testid="spm-convert-start" />
          <ams-field label="إلى شهر" kind="month" placeholder="مفتوحة" hint="فارغ = مفتوحة" [value]="monthField(endMonth())" (valueChange)="setEnd($any($event))" [error]="errors()['endMonth'] ?? null" />
        </div>
        <label class="spm-check">
          <input type="checkbox" [checked]="markSponsored()" (change)="markSponsored.set($any($event.target).checked)" data-testid="spm-convert-mark" />
          تعليم البند «مكفول»
        </label>
        <p class="hint">لا يتغير شيء تلقائيًا: لا جدول أقساط، ولا تغيير لحالة البند إلا بهذا الاختيار.</p>
        @if (general(); as g) {
          <p class="inline-error" role="alert" data-testid="spm-convert-error">{{ g }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styleUrl: './spm-forms.scss',
})
export class ConvertNeedDialog {
  private readonly api = inject(SponsorMonthApiService);
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly referenceStore = inject(ReferenceStore);
  protected readonly fundScope = inject(FundScopeStore);
  private readonly toast = inject(ToastBus);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly money = money;
  protected readonly monthField = monthField;
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;

  readonly open = model(false);
  readonly target = input<ConvertTarget | null>(null);
  readonly saved = output<CreatedSponsorship>();
  readonly closed = output<void>();

  protected readonly sponsorId = signal<string | null>(null);
  protected readonly amountOption = signal<AmountOption>('need');
  protected readonly otherAmount = signal<number | null>(null);
  protected readonly personId = signal<string | null>(null);
  protected readonly fundId = signal('');
  protected readonly startMonth = signal<string | null>(null);
  protected readonly endMonth = signal<string | null>(null);
  protected readonly markSponsored = signal(true);
  protected readonly errors = signal<Partial<Record<Field, string>>>({});
  protected readonly general = signal<string | null>(null);
  protected readonly busy = signal(false);

  private readonly lines = safeRxResource({
    params: () => (this.open() ? (this.target()?.familyId ?? null) : null),
    stream: ({ params }) => (params ? this.api.familyLines(params) : of([] as readonly FamilySponsorshipLine[])),
  });
  protected readonly line = computed(() => (this.lines.hasValue() ? (this.lines.value().find((l) => l.lineId === this.target()?.lineId) ?? null) : null));
  protected readonly lineMissing = computed(() => this.lines.hasValue() && !this.line());

  private readonly family = safeRxResource({
    params: () => (this.open() && this.target() && !this.target()!.familyNameAr ? this.target()!.familyId : null),
    stream: ({ params }) => (params ? this.lookups.beneficiaries({ ids: [params] }).pipe(map((rows) => rows[0] ?? null)) : of(null)),
  });
  protected readonly familyName = computed(() => this.target()?.familyNameAr ?? (this.family.hasValue() ? this.family.value()?.fullNameAr : null) ?? '—');
  protected readonly subtitle = computed(() => `${this.familyName()} · ${this.line()?.categoryNameAr ?? '—'}`);

  private readonly members = safeRxResource({
    params: () => (this.open() ? (this.target()?.familyId ?? null) : null),
    stream: ({ params }) => (params ? this.lookups.familyMembers(params) : of([])),
  });
  protected readonly memberOptions = computed<readonly FieldOption[]>(() =>
    (this.members.hasValue() ? this.members.value() : []).map((mm) => ({ value: mm.id, label: `${mm.fullNameAr} (${mm.relationAr})` })),
  );
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => this.fundScope.funds().filter((f) => f.isActive).map((f) => ({ value: f.id, label: f.nameAr })));

  protected readonly amountOptions = computed(() => {
    const l = this.line();
    const out: { key: AmountOption; label: string; value: number | null }[] = [];
    if (l && l.covered > 0 && l.uncovered > 0) out.push({ key: 'uncovered', label: 'المتبقي غير المغطّى', value: l.uncovered });
    out.push({ key: 'need', label: 'مبلغ الاحتياج كاملًا', value: l?.needAmount ?? null });
    out.push({ key: 'other', label: 'مبلغ آخر', value: null });
    return out;
  });
  protected readonly amount = computed<number | null>(() => {
    const l = this.line();
    switch (this.amountOption()) {
      case 'uncovered':
        return l?.uncovered ?? null;
      case 'need':
        return l?.needAmount ?? null;
      default:
        return this.otherAmount();
    }
  });

  protected readonly sponsorName = computed(() => {
    const id = this.sponsorId();
    return id ? (this.referenceStore.suppliers().get(id)?.nameAr ?? 'جارٍ التحميل…') : null;
  });

  constructor() {
    this.fundScope.ensureLoaded();
    effect(() => {
      const isOpen = this.open();
      untracked(() => {
        if (!isOpen) return;
        this.sponsorId.set(null);
        this.otherAmount.set(null);
        this.personId.set(null);
        this.fundId.set('');
        this.startMonth.set(currentMonthIso());
        this.endMonth.set(null);
        this.markSponsored.set(true);
        this.errors.set({});
        this.general.set(null);
      });
    });
    // Defaults once the line loads: the amount option (spec §5) and the line's own person.
    effect(() => {
      const l = this.line();
      untracked(() => {
        if (!l) return;
        this.amountOption.set(l.covered <= 0 ? 'need' : l.uncovered > 0 ? 'uncovered' : 'other');
        this.personId.set(l.beneficiaryId);
      });
    });
    // The fund: the header's, else the General fund.
    effect(() => {
      const options = this.fundOptions();
      untracked(() => {
        if (this.fundId() || options.length === 0) return;
        const header = this.fundScope.selectedFundId();
        const general = this.fundScope.funds().find((f) => f.kind === 'General' && f.isActive)?.id;
        this.fundId.set((header && options.some((o) => o.value === header) ? header : null) ?? general ?? options[0].value);
      });
    });
  }

  protected pickSponsor(id: string | null): void {
    this.sponsorId.set(id);
    if (id) this.referenceStore.resolveSuppliers([id]);
    this.clear('sponsor');
  }

  protected pickAmountOption(o: AmountOption): void {
    this.amountOption.set(o);
    this.clear('amount');
  }

  protected setOther(v: number | null): void {
    this.otherAmount.set(v);
    this.clear('amount');
  }

  protected setPerson(v: string | null): void {
    this.personId.set(v || null);
    this.clear('person');
  }

  protected setFund(v: string): void {
    this.fundId.set(v);
    this.clear('fund');
  }

  protected setStart(v: string | null): void {
    this.startMonth.set(monthIso(v));
    this.clear('startMonth');
  }

  protected setEnd(v: string | null): void {
    this.endMonth.set(monthIso(v));
    this.clear('endMonth');
  }

  private clear(f: Field): void {
    if (this.errors()[f]) this.errors.update((e) => ({ ...e, [f]: undefined }));
  }

  protected async save(): Promise<void> {
    const t = this.target();
    if (!t || this.busy()) return;
    this.general.set(null);
    const e: Partial<Record<Field, string>> = {};
    if (!this.sponsorId()) e.sponsor = MSG.sponsor;
    const a = this.amount();
    if (a === null) e.amount = MSG.monthly;
    else if (a <= 0) e.amount = MSG.positive;
    else if (!isMoney(a)) e.amount = MSG.cents;
    if (this.fundScope.canRead() && !this.fundId()) e.fund = MSG.fund;
    if (!this.startMonth()) e.startMonth = MSG.month;
    if (this.endMonth() && this.startMonth() && this.endMonth()! < this.startMonth()!) e.endMonth = 'إلى شهر لا يسبق من شهر.';
    this.errors.set(e);
    if (Object.keys(e).length || a === null) return;
    this.busy.set(true);
    try {
      const created = await firstValueFrom(
        this.api.createMonthly({
          model: 2,
          sponsorSupplierId: this.sponsorId()!,
          familyId: t.familyId,
          beneficiaryId: this.personId(),
          fundId: this.fundId() || null,
          categoryId: null,
          monthlyAmount: round2(a),
          startMonth: this.startMonth()!,
          endMonth: this.endMonth(),
          needLineId: t.lineId,
          markNeedSponsored: this.markSponsored(),
          notes: null,
        }),
      );
      this.toast.show(`تم حفظ الكفالة ${created.number} — ${money(a)} شهريًا`, 'success');
      this.open.set(false);
      this.saved.emit(created);
    } catch (error: unknown) {
      const { field, message } = fieldOfError(
        error,
        {
          'Sponsorship.SponsorNotDonor': 'sponsor',
          'Sponsorship.SponsorInactive': 'sponsor',
          'Sponsorship.SponsorNotFound': 'sponsor',
          'Sponsorship.MemberNotInFamily': 'person',
          'Sponsorship.MemberInactive': 'person',
          'Sponsorship.MonthBeforeStart': 'startMonth',
          'Finance.FundInactive': 'fund',
        },
        { sponsorSupplierId: 'sponsor', monthlyAmount: 'amount', startMonth: 'startMonth', endMonth: 'endMonth', beneficiaryId: 'person', fundId: 'fund' },
      );
      if (field) this.errors.set({ [field]: message });
      else this.general.set(message);
      refocusAfterError(this.host);
    } finally {
      this.busy.set(false);
    }
  }
}
