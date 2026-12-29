import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import type { ExpenseLineNeed, MoneyKind, MoneyLine, MoneyLineInput } from '@data/beneficiaries/models/case-data.model';
import type { NeedDto } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { drawerParam } from '@core/router/drawer-param';
import { AmsMenuButton, type MenuItem } from '@ui/menu-button/menu-button';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import { AmsIcon } from '@ui/icon/icon';
import { enumLabel } from '@util/enum-labels';
import { NeedCreate } from '../needs/need-create';
import { NeedWindow } from '../needs/need-window';
import { needStatusVariant } from '../needs/need-rules';
import { ExpenseToNeeds } from './expense-to-needs';
import { ExpenseWindow } from './expense-window';
import type { BeneficiarySummary } from '@data/reference/models/master-data.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { isMoney } from '@util/money';
import { ToastBus } from '@util/toast-bus';
import { safeRxResource } from '@util/safe-resource';

/** One editable row. `restricted` rows (a pre-NWF medical link the caller can't see) are kept as stored, not editable. */
interface Row {
  readonly key: number;
  readonly id: string | null;
  readonly beneficiaryId: string;
  readonly typeId: string;
  readonly amount: number | null;
  readonly note: string;
  readonly restricted: boolean;
  readonly typeAr: string;
}

const FAMILY = 'المستفيد';

/**
 * FC W2 / NWF (05, D26-D28 «الدخل والمصروفات»): the family's income and expense lists, grouped by person and «الأسرة».
 * Income has no need column. An expense line carries a status pill («قائم» / «مكتمل»; a completed line is greyed
 * «لا يُحتسب»), «احتياجات: n» that opens and closes its need sub-rows (`aria-expanded`) (a click opens the need
 * window), a checkbox on an open line (the bulk bar «تحويل إلى احتياج (n)») and a row menu «تحويل إلى احتياج» /
 * «تعليم كمكتمل» / «إعادة فتح». A click anywhere else on the line opens the expense window (`?expense=`); the checkbox,
 * the toggle and the menu keep their own job. «تعديل» replaces a kind's list (`PUT`), lines updated by id so a kept line
 * keeps its status; the server returns the recomputed totals.
 */
@Component({
  selector: 'app-family-money-tab',
  imports: [AmsButton, AmsCard, AmsDialog, AmsField, AmsIcon, AmsMenuButton, AmsOpener, AmsPill, ExpenseToNeeds, ExpenseWindow, NeedCreate, NeedWindow],
  template: `
    <div class="money-summary" data-testid="money-summary">
      <span>صافي الدخل: <b class="num" [class.negative]="family().totals.netIncome < 0" data-testid="money-net">{{ fmt(family().totals.netIncome) }}</b></span>
      <span>نصيب الفرد: <b class="num" [class.negative]="(family().totals.incomePerCapita ?? 0) < 0" data-testid="money-per-capita">{{ family().totals.incomePerCapita === null ? '—' : fmt(family().totals.incomePerCapita) }}</b></span>
      <span class="muted">(الأفراد النشطون {{ family().totals.membersCount }} — بنود المتوفَّين والمغادرين والمصروفات المكتملة لا تُحتسب)</span>
    </div>
    @for (kind of kinds; track kind) {
      <ams-card [heading]="kind === 'incomes' ? 'الدخل الشهري' : 'المصروفات الشهرية'" [attr.data-testid]="'money-' + kind">
        @if (kind === 'expenses' && selected().size > 0) {
          <div class="money-bulk" role="region" aria-label="المصروفات المحددة" data-testid="money-bulk">
            <span>{{ selected().size }} محدد</span>
            <ams-button variant="primary" (click)="openConvert(selectedLines())" data-testid="money-bulk-convert">تحويل إلى احتياج ({{ selected().size }})</ams-button>
            <ams-button variant="ghost" (click)="selected.set(emptySet)">إلغاء التحديد</ams-button>
          </div>
        }
        @for (group of groups(kind); track group.who) {
          <h4 class="money-group">{{ group.who }}</h4>
          <table class="money-table ams-cards-phone">
            <thead>
              <tr>
                @if (kind === 'expenses') {
                  <th class="money-tick"><span class="sr-only">تحديد</span></th>
                }
                <th class="money-name">النوع</th><th>المبلغ</th>
                @if (kind === 'expenses') {
                  <th>الحالة</th><th>الاحتياجات</th><th><span class="sr-only">إجراءات</span></th>
                }
              </tr>
            </thead>
            <tbody>
              @for (l of group.lines; track l.id) {
                @if (kind === 'expenses') {
                  <tr
                    class="money-line"
                    tabindex="0"
                    [attr.data-testid]="'money-line-' + l.id"
                    [class.excluded]="excluded(l)"
                    [class.completed]="l.status === 'Completed'"
                    (click)="expense.open(l.id)"
                    (keydown.enter)="expense.open(l.id)"
                  >
                    <td class="money-tick">
                      @if (canEdit() && l.status !== 'Completed' && !l.isRestricted) {
                        <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -- the box inside has the keys; the label only keeps its press from the row -->
                        <label class="money-pick" (click)="$event.stopPropagation()">
                        <input
                          type="checkbox"
                          [checked]="selected().has(l.id)"
                          [attr.aria-label]="'تحديد ' + l.typeAr"
                          (keydown.enter)="$event.stopPropagation()"
                          (change)="toggleSelected(l.id)"
                          [attr.data-testid]="'money-select-' + l.id"
                        />
                        </label>
                      }
                    </td>
                    <td class="money-name">
                      <span class="one" [title]="l.typeAr">{{ l.typeAr }}</span>
                      <span class="one sub" [title]="l.note ?? ''">
                        {{ l.isRestricted ? '—' : (l.note ?? '—') }}
                        @if (excluded(l)) {
                          <span class="excluded-note" [attr.data-testid]="'money-excluded-' + l.id">لا تُحتسب ({{ statusOf(l) }})</span>
                        }
                      </span>
                    </td>
                    <td class="num" data-label="المبلغ">{{ fmt(l.amount) }}</td>
                    <td data-label="الحالة">
                      <ams-pill [variant]="l.status === 'Completed' ? 'archived' : 'info'" [attr.data-testid]="'money-status-' + l.id">{{ expenseStatus(l) }}</ams-pill>
                      @if (l.status === 'Completed') {
                        <span class="sub">لا يُحتسب</span>
                      }
                    </td>
                    <td data-label="الاحتياجات">
                      @if (l.needs?.length) {
                        <ams-opener
                          [expanded]="expanded().has(l.id)"
                          [aria-label]="'احتياجات ' + l.typeAr"
                          (click)="$event.stopPropagation(); toggleExpanded(l.id)"
                          (keydown.enter)="$event.stopPropagation()"
                          [testId]="'money-toggle-' + l.id"
                          >احتياجات: {{ l.needs?.length ?? 0 }} <ams-icon [name]="expanded().has(l.id) ? 'chevronD' : 'chevronL'" [size]="14"
                        /></ams-opener>
                      } @else {
                        احتياجات: 0
                      }
                    </td>
                    <td class="money-menu" (click)="$event.stopPropagation()" (keydown.enter)="$event.stopPropagation()">
                      @if (canEdit() && !l.isRestricted) {
                        <ams-menu-button label="إجراءات" icon="menu" variant="secondary" [items]="lineMenu(l)" (selected)="onLineMenu(l, $event)" [testId]="'money-menu-' + l.id" />
                      }
                    </td>
                  </tr>
                  @if (expanded().has(l.id)) {
                    @for (n of l.needs ?? []; track n.id) {
                      <tr class="money-need" tabindex="0" (click)="needs.open(n.id)" (keydown.enter)="needs.open(n.id)" [attr.data-testid]="'money-need-' + n.number">
                        <td class="money-tick"></td>
                        <td class="money-name"><bdi dir="ltr">{{ n.number }}</bdi> · {{ needKind(n) }}</td>
                        <td class="num" data-label="المبلغ">{{ n.kind === 'Finance' ? fmt(n.amount) : '—' }}</td>
                        <td data-label="الحالة"><ams-pill [variant]="needVariant(n)">{{ needStatus(n) }}</ams-pill></td>
                        <td colspan="2"></td>
                      </tr>
                    }
                  }
                } @else {
                  <tr [attr.data-testid]="'money-line-' + l.id" [class.excluded]="excluded(l)">
                    <td class="money-name">
                      <span class="one" [title]="l.typeAr">{{ l.typeAr }}</span>
                      <span class="one sub" [title]="l.note ?? ''">
                        {{ l.isRestricted ? '—' : (l.note ?? '—') }}
                        @if (excluded(l)) {
                          <span class="excluded-note" [attr.data-testid]="'money-excluded-' + l.id">لا تُحتسب ({{ statusOf(l) }})</span>
                        }
                      </span>
                    </td>
                    <td class="num" data-label="المبلغ">{{ fmt(l.amount) }}</td>
                  </tr>
                }
              }
            </tbody>
          </table>
        } @empty {
          <p class="muted">لا توجد بنود.</p>
        }
        <p class="money-total" [attr.data-testid]="'money-total-' + kind">الإجمالي: <b class="num">{{ fmt(total(kind)) }}</b></p>
        @if (canEdit()) {
          <ams-button variant="secondary" (click)="startEdit(kind)" [attr.data-testid]="'money-edit-' + kind">تعديل</ams-button>
        }
      </ams-card>
    }

    <!-- RD2 (§5b.2, M1 md): the lines of one kind, edited in a centred dialog; one PUT replaces them, by id. -->
    @if (editing(); as kind) {
      <ams-dialog [open]="true" (openChange)="$event || editing.set(null)" [title]="kind === 'incomes' ? 'بنود الدخل الشهري' : 'بنود المصروفات الشهرية'" [subtitle]="family().nameAr" size="md" [busy]="busy()" [dirty]="moneyDirty()" [testId]="'money-dialog-' + kind" (saved)="save(kind)">
          <div class="money-editor">
        @for (r of rows(); track r.key; let i = $index) {
          <div class="money-row" [attr.data-testid]="'money-row-' + i">
            @if (r.restricted) {
              <p class="muted">{{ r.typeAr }} — {{ fmt(r.amount) }} (مرتبط ببند طبي مخفي — يبقى كما هو)</p>
            } @else {
              <ams-field label="لمن" kind="select" [optional]="true" emptyLabel="الأسرة كلها" [options]="peopleOptions()" [value]="r.beneficiaryId" (valueChange)="set(i, 'beneficiaryId', $event ?? '')" />
              <ams-field label="النوع" kind="select" [options]="typeOptions(kind)" [value]="r.typeId" (valueChange)="set(i, 'typeId', $event ?? '')" />
              <ams-field label="المبلغ (جنيه)" kind="number" [step]="0.01" [minValue]="0" [value]="r.amount" (valueChange)="set(i, 'amount', $event)" />
              <ams-field label="ملاحظة" [optional]="true" [value]="r.note" (valueChange)="set(i, 'note', $event ?? '')" />
              <ams-button variant="ghost" (click)="remove(i)">حذف البند</ams-button>
            }
          </div>
        }
        <ams-button variant="secondary" (click)="add()" [attr.data-testid]="'money-add-' + kind">+ بند</ams-button>
        <p class="money-total">الإجمالي بعد الحفظ: <b class="num" [attr.data-testid]="'money-live-' + kind">{{ fmt(liveTotal()) }}</b></p>
        @if (error(); as e) {
          <p class="inline-error" role="alert" [attr.data-testid]="'money-error-' + kind">{{ e }}</p>
        }
          </div>
      </ams-dialog>
    }

    <app-expense-window
      [open]="!!expense.id()"
      [line]="openLine()"
      [canEdit]="canEdit()"
      [busy]="busy()"
      (closed)="expense.close()"
      (convert)="openConvert([$event])"
      (complete)="setStatus($event, true)"
      (reopen)="setStatus($event, false)"
      (edit)="expense.close(); startEdit('expenses')"
      (needOpened)="needs.open($event)"
    />
    <app-expense-to-needs
      [(open)]="convertOpen"
      [familyId]="family().id"
      [lines]="convertLines()"
      [people]="people.value() ?? []"
      [tree]="tree.value() ?? []"
      [suggested]="usualCategories()"
      [skipped]="convertSkipped()"
      (converted)="onConverted()"
      (needOpened)="needs.open($event)"
    />
    <app-need-window
      #win
      [needId]="needs.id()"
      [readOnly]="readOnly()"
      (closed)="needs.close()"
      (changed)="reloadExpenses()"
      (deleted)="needs.close()"
      (editRequested)="editNeed($event)"
      (copyRequested)="editNeed(null, $event)"
      (expenseRequested)="needs.close(); expense.open($event)"
    />
    <app-need-create
      [(open)]="needEditOpen"
      [familyId]="family().id"
      [familyNameAr]="family().nameAr"
      [people]="people.value() ?? []"
      [tree]="tree.value() ?? []"
      [editing]="needEditing()"
      [copyOf]="needCopied()"
      (saved)="win.reload(); reloadExpenses(); $event && needs.open($event.id)"
    />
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
  protected readonly expenses = safeRxResource({ params: () => this.family().id, stream: ({ params }) => this.api.money(params, 'expenses') });
  protected readonly people = safeRxResource({ params: () => this.family().id, stream: ({ params }) => this.membersApi.list(params) });
  protected readonly tree = safeRxResource({ params: () => (this.canEdit() ? true : undefined), stream: () => this.needsApi.pickerTree() });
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

  // ─── NWF (D26-D28): expense status, needs under a line, selection, the windows ──────────────────────────────────
  protected readonly expense = drawerParam('expense');
  protected readonly needs = drawerParam('open');
  protected readonly emptySet: ReadonlySet<string> = new Set();
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly expanded = signal<ReadonlySet<string>>(new Set());
  protected readonly convertOpen = signal(false);
  protected readonly convertLines = signal<readonly MoneyLine[]>([]);
  /** The selected expenses left out because a Draft need of theirs is still open. */
  protected readonly convertSkipped = signal<readonly string[]>([]);
  /** Expense type → the need category it suggests. */
  protected readonly usualCategories = computed<ReadonlyMap<string, string>>(
    () => new Map((this.expenseTypes.value() ?? []).flatMap((t) => (t.needCategoryId ? [[t.id, t.needCategoryId] as const] : []))),
  );
  private late: ReturnType<typeof setTimeout> | undefined;
  private readonly stopLate = inject(DestroyRef).onDestroy(() => clearTimeout(this.late));
  protected readonly needEditOpen = signal(false);
  protected readonly needEditing = signal<NeedDto | null>(null);

  protected readonly openLine = computed(() => {
    const id = this.expense.id();
    return id ? (this.lines('expenses').find((l) => l.id === id) ?? null) : null;
  });
  protected readonly selectedLines = computed(() => this.lines('expenses').filter((l) => this.selected().has(l.id)));

  protected toggleSelected(id: string): void {
    const next = new Set(this.selected());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selected.set(next);
  }

  protected toggleExpanded(id: string): void {
    const next = new Set(this.expanded());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.expanded.set(next);
  }

  protected lineMenu(l: MoneyLine): readonly MenuItem[] {
    return l.status === 'Completed'
      ? [{ id: 'reopen', label: 'إعادة فتح', path: null, query: null }]
      : [
          { id: 'convert', label: 'تحويل إلى احتياج', path: null, query: null },
          { id: 'complete', label: 'تعليم كمكتمل', detail: 'لا يُحتسب في مصروفات الأسرة', path: null, query: null },
        ];
  }

  protected onLineMenu(l: MoneyLine, id: string): void {
    if (id === 'convert') this.openConvert([l]);
    else if (id === 'complete') void this.setStatus(l, true);
    else if (id === 'reopen') void this.setStatus(l, false);
  }

  protected openConvert(lines: readonly MoneyLine[]): void {
    const usable = lines.filter((l) => l.status !== 'Completed' && !l.isRestricted);
    const waiting = (l: MoneyLine): string | undefined => l.needs?.find((n) => n.status === 'Draft')?.number;
    const open = usable.filter((l) => !waiting(l));
    const skipped = usable.filter((l) => waiting(l)).map((l) => `${l.typeAr} (${waiting(l)})`);
    if (!open.length) {
      if (skipped.length) this.toast.show(`يوجد احتياج مفتوح بالفعل: ${skipped.join('، ')}. نفّذه أو ألغِه أولًا.`, 'danger');
      return;
    }
    if (open.length > 50) {
      this.toast.show('يمكن تحويل 50 مصروفًا على الأكثر في المرة الواحدة.', 'danger');
      return;
    }
    this.expense.close();
    this.convertSkipped.set(skipped);
    this.convertLines.set(open);
    this.convertOpen.set(true);
  }

  protected onConverted(): void {
    this.selected.set(new Set());
    this.reloadExpenses();
    // A need closes a moment after its document (the outbox), so the lines are read once more.
    clearTimeout(this.late);
    this.late = setTimeout(() => this.reloadExpenses(), 2000);
  }

  protected async setStatus(l: MoneyLine, complete: boolean): Promise<void> {
    this.busy.set(true);
    try {
      await firstValueFrom(complete ? this.needsApi.completeExpense(this.family().id, l.id) : this.needsApi.reopenExpense(this.family().id, l.id));
      this.toast.show(complete ? `«${l.typeAr}» مكتمل ولا يُحتسب.` : `أُعيد فتح «${l.typeAr}».`, 'success');
      const next = new Set(this.selected());
      next.delete(l.id);
      this.selected.set(next);
      this.reloadExpenses();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  protected readonly needCopied = signal<NeedDto | null>(null);
  protected editNeed(n: NeedDto | null, copyOf: NeedDto | null = null): void {
    this.needEditing.set(n);
    this.needCopied.set(copyOf);
    this.needEditOpen.set(true);
  }

  protected reloadExpenses(): void {
    this.expenses.reload();
    this.changed.emit();
  }

  protected expenseStatus(l: MoneyLine): string {
    return enumLabel('expenseStatus', l.status ?? 'Open');
  }
  protected needKind(n: ExpenseLineNeed): string {
    return enumLabel('needKind', n.kind);
  }
  protected needStatus(n: ExpenseLineNeed): string {
    return enumLabel('needStatus', n.status);
  }
  protected needVariant(n: ExpenseLineNeed) {
    return needStatusVariant(n.status);
  }
  protected typeOptions(kind: MoneyKind): readonly FieldOption[] {
    return ((kind === 'incomes' ? this.incomeTypes.value() : this.expenseTypes.value()) ?? []).map((t) => ({ value: t.id, label: t.nameAr }));
  }

  protected lines(kind: MoneyKind): readonly MoneyLine[] {
    return (kind === 'incomes' ? this.incomes.value() : this.expenses.value())?.lines ?? [];
  }

  /** FC-FIX-1 (M6) / D28: the counted lines only - a Deceased / Left person's line and a completed expense («لا يُحتسب»)
   *  are left out, so the total matches the family's stored figures. */
  protected total(kind: MoneyKind): number {
    return this.lines(kind).filter((l) => !this.excluded(l) && l.status !== 'Completed').reduce((sum, l) => sum + l.amount, 0);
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
      this.selected.set(new Set());
      this.expanded.set(new Set());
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
        key: this.nextKey++, id: l.id, beneficiaryId: l.beneficiaryId ?? '', typeId: l.typeId,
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
    this.rows.set([...this.rows(), { key: this.nextKey++, id: null, beneficiaryId: '', typeId: '', amount: null, note: '', restricted: false, typeAr: '' }]);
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
      id: r.id, beneficiaryId: r.beneficiaryId || null, typeId: r.typeId, amount: r.amount ?? 0,
      note: r.note.trim() || null,
    }));
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.saveMoney(this.family().id, kind, lines));
      this.editing.set(null);
      this.selected.set(new Set());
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
