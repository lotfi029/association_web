import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import type { MoneyKind, MoneyLine, MoneyLineInput } from '@data/beneficiaries/models/case-data.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import type { BeneficiarySummary } from '@data/reference/models/master-data.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { isMoney } from '@util/money';
import { ToastBus } from '@util/toast-bus';
import { safeRxResource } from '@util/safe-resource';

/** One editable row. `restricted` rows (a medical link the caller can't see) are kept as stored and not editable. */
interface Row {
  readonly key: number;
  readonly id: string | null;
  readonly beneficiaryId: string;
  readonly typeId: string;
  readonly needLineId: string;
  readonly amount: number | null;
  readonly note: string;
  readonly restricted: boolean;
  readonly typeAr: string;
}

const FAMILY = 'المستفيد';

/**
 * FC W2 (plan §5 «الدخل والمصروفات»): the family's income and expense lists, grouped by person and «الأسرة», each line
 * optionally «مرتبط ببند احتياج» (a need line of the family; it sets the person — the server's rule). Edit replaces the
 * list (`PUT …/incomes|expenses`) and the server returns the recomputed totals; the totals shown while editing are live.
 * A line tied to a medical need line without `Members.Health` is shown as «مرتبط ببند طبي مخفي» and kept as stored.
 */
@Component({
  selector: 'app-family-money-tab',
  imports: [AmsButton, AmsCard, AmsDialog, AmsField],
  template: `
    <div class="money-summary" data-testid="money-summary">
      <span>صافي الدخل: <b class="num" [class.negative]="family().totals.netIncome < 0" data-testid="money-net">{{ fmt(family().totals.netIncome) }}</b></span>
      <span>نصيب الفرد: <b class="num" [class.negative]="(family().totals.incomePerCapita ?? 0) < 0" data-testid="money-per-capita">{{ family().totals.incomePerCapita === null ? '—' : fmt(family().totals.incomePerCapita) }}</b></span>
      <span class="muted">(الأفراد النشطون {{ family().totals.membersCount }} — بنود المتوفَّين والمغادرين لا تُحتسب)</span>
    </div>
    @for (kind of kinds; track kind) {
      <ams-card [heading]="kind === 'incomes' ? 'الدخل الشهري' : 'المصروفات الشهرية'" [attr.data-testid]="'money-' + kind">
        @for (group of groups(kind); track group.who) {
          <h4 class="money-group">{{ group.who }}</h4>
          <table class="money-table">
            <thead><tr><th>النوع</th><th>مرتبط ببند احتياج</th><th>المبلغ</th><th>ملاحظة</th></tr></thead>
            <tbody>
              @for (l of group.lines; track l.id) {
                <tr [attr.data-testid]="'money-line-' + l.id" [class.excluded]="excluded(l)">
                  <td>{{ l.typeAr }}</td>
                  <td>{{ l.isRestricted ? 'مرتبط ببند طبي مخفي' : (l.needLineAr ?? '—') }}</td>
                  <td class="num">{{ fmt(l.amount) }}</td>
                  <td>
                    {{ l.isRestricted ? '—' : (l.note ?? '—') }}
                    @if (excluded(l)) {
                      <span class="excluded-note" [attr.data-testid]="'money-excluded-' + l.id">لا تُحتسب ({{ statusOf(l) }})</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        } @empty {
          <p class="muted">لا توجد بنود.</p>
        }
        <p class="money-total" [attr.data-testid]="'money-total-' + kind">الإجمالي: <b class="num">{{ fmt(total(kind)) }}</b></p>
        @if (canEdit()) {
          <ams-button variant="secondary" size="sm" (click)="startEdit(kind)" [attr.data-testid]="'money-edit-' + kind">تعديل</ams-button>
        }
      </ams-card>
    }

    <!-- RD2 (§5b.2, M1 md): the lines of one kind, edited in a centred dialog; one PUT replaces them, as before. -->
    @if (editing(); as kind) {
      <ams-dialog [open]="true" (openChange)="$event || editing.set(null)" [title]="kind === 'incomes' ? 'بنود الدخل الشهري' : 'بنود المصروفات الشهرية'" [subtitle]="family().nameAr" size="md" [busy]="busy()" [dirty]="moneyDirty()" [testId]="'money-dialog-' + kind" (saved)="save(kind)">
          <div class="money-editor">
        @for (r of rows(); track r.key; let i = $index) {
          <div class="money-row" [attr.data-testid]="'money-row-' + i">
            @if (r.restricted) {
              <p class="muted">{{ r.typeAr }} — {{ fmt(r.amount) }} (مرتبط ببند طبي مخفي — يبقى كما هو)</p>
            } @else {
              <ams-field label="لمن" kind="select" [optional]="true" [options]="peopleOptions()" [value]="r.beneficiaryId" (valueChange)="set(i, 'beneficiaryId', $any($event) ?? '')" />
              <ams-field label="النوع" kind="select" [options]="typeOptions(kind)" [value]="r.typeId" (valueChange)="set(i, 'typeId', $any($event) ?? '')" />
              <ams-field label="مرتبط ببند احتياج" kind="select" [optional]="true" [options]="lineOptions()" [value]="r.needLineId" (valueChange)="set(i, 'needLineId', $any($event) ?? '')" />
              <ams-field label="المبلغ (جنيه)" kind="number" [step]="0.01" [minValue]="0" [value]="r.amount" (valueChange)="set(i, 'amount', $any($event))" />
              <ams-field label="ملاحظة" [optional]="true" [value]="r.note" (valueChange)="set(i, 'note', $any($event) ?? '')" />
              <ams-button variant="ghost" size="sm" (click)="remove(i)">حذف البند</ams-button>
            }
          </div>
        }
        <ams-button variant="secondary" size="sm" (click)="add()" [attr.data-testid]="'money-add-' + kind">+ بند</ams-button>
        <p class="money-total">الإجمالي بعد الحفظ: <b class="num" [attr.data-testid]="'money-live-' + kind">{{ fmt(liveTotal()) }}</b></p>
        @if (error(); as e) {
          <p class="inline-error" role="alert" [attr.data-testid]="'money-error-' + kind">{{ e }}</p>
        }
          </div>
      </ams-dialog>
    }
  `,
  styleUrls: ['../family-shared.scss', './case-data.scss'],
})
export class FamilyMoneyTab {
  private readonly api = inject(CaseDataApiService);
  private readonly membersApi = inject(FamilyMembersApiService);
  private readonly needsApi = inject(NeedsApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly family = input.required<BeneficiarySummary>();
  readonly readOnly = input(false);
  readonly changed = output<void>();

  protected readonly kinds: readonly MoneyKind[] = ['incomes', 'expenses'];
  protected readonly canEdit = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Beneficiaries.Update));

  private readonly incomes = safeRxResource({ params: () => this.family().id, stream: ({ params }) => this.api.money(params, 'incomes') });
  private readonly expenses = safeRxResource({ params: () => this.family().id, stream: ({ params }) => this.api.money(params, 'expenses') });
  private readonly people = safeRxResource({ params: () => this.family().id, stream: ({ params }) => this.membersApi.list(params) });
  private readonly needs = safeRxResource({ params: () => this.family().id, stream: ({ params }) => this.needsApi.familyNeeds(params) });
  private readonly incomeTypes = safeRxResource({ stream: () => this.api.picker('income-types') });
  private readonly expenseTypes = safeRxResource({ stream: () => this.api.picker('expense-types') });

  protected readonly editing = signal<MoneyKind | null>(null);
  protected readonly rows = signal<readonly Row[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  private nextKey = 0;

  protected readonly peopleOptions = computed<readonly FieldOption[]>(() =>
    (this.people.value() ?? []).filter((p) => p.status === 'Active').map((p) => ({ value: p.id, label: `${p.fullNameAr} (${p.relationAr})` })),
  );
  protected readonly lineOptions = computed<readonly FieldOption[]>(() =>
    (this.needs.value() ?? []).flatMap((n) => n.lines.filter((l) => l.status !== 'Cancelled').map((l) => ({ value: l.id, label: `${n.needNumber} — ${l.categoryPathAr}` }))),
  );
  protected typeOptions(kind: MoneyKind): readonly FieldOption[] {
    return ((kind === 'incomes' ? this.incomeTypes.value() : this.expenseTypes.value()) ?? []).map((t) => ({ value: t.id, label: t.nameAr }));
  }

  protected lines(kind: MoneyKind): readonly MoneyLine[] {
    return (kind === 'incomes' ? this.incomes.value() : this.expenses.value())?.lines ?? [];
  }

  /** FC-FIX-1 (M6): the counted lines only - a Deceased / Left person's line («لا تُحتسب») is left out, so the total
   *  matches the family's stored net income. */
  protected total(kind: MoneyKind): number {
    return this.lines(kind).filter((l) => !this.excluded(l)).reduce((sum, l) => sum + l.amount, 0);
  }

  /** «الأسرة» first, then each person in name order. */
  protected groups(kind: MoneyKind): readonly { readonly who: string; readonly lines: readonly MoneyLine[] }[] {
    const map = new Map<string, MoneyLine[]>();
    for (const l of this.lines(kind)) {
      const who = l.beneficiaryNameAr ?? FAMILY;
      map.set(who, [...(map.get(who) ?? []), l]);
    }

    return [...map.entries()].sort(([a], [b]) => (a === FAMILY ? -1 : b === FAMILY ? 1 : a.localeCompare(b, 'ar'))).map(([who, lines]) => ({ who, lines }));
  }

  protected readonly liveTotal = computed(() =>
    this.rows().filter((r) => !(r.beneficiaryId && this.inactive().has(r.beneficiaryId))).reduce((sum, r) => sum + (r.amount ?? 0), 0),
  );

  /** FC-FIX-1 (M5): Back / Forward to another family keeps this component - never carry an open edit across, or «حفظ»
   *  would send the first family's rows to the second. */
  /** FC-FIX-2 (W-M6): the id alone - a reload after a save is a new object with the same id and must not close the edit. */
  private readonly familyId = computed(() => this.family().id);
  private readonly resetOnFamily = effect(() => {
    if (!this.familyId()) return;
    untracked(() => {
      this.editing.set(null);
      this.rows.set([]);
      this.error.set(null);
    });
  });

  /** ERD rule 6: a Deceased or Left person's lines are kept but never counted. */
  private readonly inactive = computed(() => new Map((this.people.value() ?? []).filter((p) => p.status !== 'Active').map((p) => [p.id, p.statusAr])));

  protected excluded(l: MoneyLine): boolean {
    return !!l.beneficiaryId && this.inactive().has(l.beneficiaryId);
  }

  protected statusOf(l: MoneyLine): string {
    return (l.beneficiaryId && this.inactive().get(l.beneficiaryId)) || '';
  }

  protected fmt(value: number | null): string {
    return money(value);
  }

  protected startEdit(kind: MoneyKind): void {
    this.rows.set(
      this.lines(kind).map((l) => ({
        key: this.nextKey++, id: l.id, beneficiaryId: l.beneficiaryId ?? '', typeId: l.typeId, needLineId: l.needLineId ?? '',
        amount: l.amount, note: l.note ?? '', restricted: l.isRestricted, typeAr: l.typeAr,
      })),
    );
    this.moneyInitial = JSON.stringify(this.rows().map((r) => ({ ...r, key: 0 })));
    this.error.set(null);
    this.editing.set(kind);
  }

  private moneyInitial = '';
  protected readonly moneyDirty = computed(() => JSON.stringify(this.rows().map((r) => ({ ...r, key: 0 }))) !== this.moneyInitial);

  protected add(): void {
    this.rows.set([...this.rows(), { key: this.nextKey++, id: null, beneficiaryId: '', typeId: '', needLineId: '', amount: null, note: '', restricted: false, typeAr: '' }]);
  }

  protected remove(i: number): void {
    this.rows.set(this.rows().filter((_, k) => k !== i));
  }

  protected set<K extends keyof Row>(i: number, key: K, value: Row[K]): void {
    this.rows.set(this.rows().map((r, k) => (k === i ? { ...r, [key]: value } : r)));
  }

  protected async save(kind: MoneyKind): Promise<void> {
    const editable = this.rows().filter((r) => !r.restricted);
    if (editable.some((r) => !r.typeId)) {
      this.error.set('اختر النوع لكل بند.');
      return;
    }

    if (editable.some((r) => r.amount === null || !isMoney(r.amount))) {
      this.error.set('المبلغ رقم غير سالب بخانتين عشريتين على الأكثر.');
      return;
    }

    const lines: MoneyLineInput[] = this.rows().map((r) => ({
      id: r.id, beneficiaryId: r.beneficiaryId || null, typeId: r.typeId, needLineId: r.needLineId || null, amount: r.amount ?? 0,
      note: r.note.trim() || null,
    }));
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.saveMoney(this.family().id, kind, lines));
      this.editing.set(null);
      (kind === 'incomes' ? this.incomes : this.expenses).reload();
      this.toast.show('تم الحفظ.', 'success');
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }
}
