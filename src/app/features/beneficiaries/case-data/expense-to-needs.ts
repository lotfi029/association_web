import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked, viewChildren } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import type { MoneyLine } from '@data/beneficiaries/models/case-data.model';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import type { AfterConvert, ConvertRefusedRow, NeedCategoryNode } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { ToastBus } from '@util/toast-bus';
import { draftErrors, EMPTY_NEED_DRAFT, inputOf, NeedFields, type NeedDraft } from '../needs/need-fields';

interface Block {
  readonly line: MoneyLine;
  readonly draft: NeedDraft;
  readonly afterConvert: AfterConvert;
}

/** The Arabic of the codes a conversion row can be refused with (the API's `ErrorMessages.resx`; a row carries the code
 *  only, so a `{0}` is left out). Anything else falls back to the server's `detail`. */
const ROW_TEXT: Readonly<Record<string, string>> = {
  'FamilyMoney.LineNotFound': 'بند الدخل أو المصروف غير موجود.',
  'Expense.LineNotOpen': 'هذا المصروف مكتمل؛ أعد فتحه أولًا.',
  'Expense.HasOpenNeed': 'لهذا المصروف احتياج مسودة؛ أكمله أو ألغِه قبل تحويله مرة أخرى.',
  'Expense.CannotConvert': 'لا يمكن تحويل هذا المصروف الآن.',
  'Need.RootRequired': 'اختر تصنيفًا رئيسيًا من شجرة الاحتياجات.',
  'Need.CategoryNotSelectable': 'اختر بندًا قابلاً للاختيار تحت التصنيف الرئيسي المختار.',
  'Need.CategoryInactive': 'تصنيف الاحتياج هذا غير مفعّل.',
  'Need.TargetFamilyOnly': 'هذا الاحتياج للمستفيد كله — لا تختر فردًا.',
  'Need.TargetBeneficiaryOnly': 'هذا الاحتياج لشخص واحد — اختر الشخص.',
  'Need.BeneficiaryNotInFamily': 'هذا الفرد ليس من أفراد الأسرة النشطين.',
  'Need.MinAge': 'سن الشخص أقل من الحد الأدنى لهذا الاحتياج.',
  'Need.SocialStatus': 'الحالة الاجتماعية للشخص لا تناسب هذا الاحتياج.',
  'Need.HealthRequired': 'الاحتياجات الطبية (الحساسة) تحتاج صلاحية البيانات الصحية للأفراد.',
  'Need.ItemRequired': 'اختر الصنف والكمية للاحتياج المخزني.',
  'Need.AmountRequired': 'أدخل المبلغ للاحتياج المالي.',
  'Need.ItemNotFound': 'الصنف غير موجود أو غير نشط.',
  'Need.WarehouseNotFound': 'المخزن غير موجود أو غير نشط.',
  'Need.AccountNotFound': 'الحساب غير موجود.',
  'Need.ExpenseCategoryNotFound': 'بند المصروف غير موجود أو غير نشط.',
};

/**
 * NWF (05, D26-D28 «تحويل إلى احتياج»): the conversion window (SFW side window). One block per expense line: the line's
 * facts read only (type, person, amount, note), the need's own fields (the shared `app-need-fields`, not a copy) with
 * الأولوية, and «المصروف بعد التحويل» (يبقى قائمًا · يُعلَّم مكتملًا الآن · يكتمل عند اكتمال الاحتياج). One «تحويل»: all or
 * nothing on the server; a refusal shows under the row it belongs to (`extensions.rows`), else the server's `detail`.
 */
@Component({
  selector: 'app-expense-to-needs',
  imports: [AmsButton, AmsDrawer, AmsSegmented, NeedFields],
  template: `
    <ams-drawer sizeKey="expense-to-needs" [open]="open()" [title]="'تحويل إلى احتياج (' + blocks().length + ')'" [pageLink]="null" (closed)="close()">
      <div class="conv" data-testid="expense-to-needs">
        @for (b of blocks(); track b.line.id; let i = $index) {
          <section class="conv-block" [attr.data-testid]="'convert-block-' + i" [attr.aria-label]="'المصروف ' + b.line.typeAr">
            <dl class="conv-facts">
              <dt>المصروف</dt>
              <dd>{{ b.line.typeAr }}</dd>
              <dt>لمن</dt>
              <dd>{{ b.line.beneficiaryNameAr ?? 'الأسرة كلها' }}</dd>
              <dt>المبلغ</dt>
              <dd class="num">{{ fmt(b.line.amount) }}</dd>
              <dt>ملاحظة</dt>
              <dd>{{ b.line.note || '—' }}</dd>
            </dl>
            <app-need-fields
              [draft]="b.draft"
              (draftChange)="setDraft(i, $event)"
              [people]="people()"
              [tree]="tree()"
              [errors]="tried() ? errorsOf(b) : {}"
              [showPriority]="true"
            />
            <div class="conv-after">
              <span class="conv-after__label">المصروف بعد التحويل</span>
              <ams-segmented label="المصروف بعد التحويل" [options]="afterOptions" [value]="b.afterConvert" (valueChange)="setAfter(i, $any($event))" [attr.data-testid]="'convert-after-' + i" />
            </div>
            @if (rowErrors()[i]; as msg) {
              <p class="inline-error" role="alert" [attr.data-testid]="'convert-error-' + i">{{ msg }}</p>
            }
          </section>
        }
        @if (error(); as e) {
          <p class="inline-error" role="alert" data-testid="convert-error">{{ e }}</p>
        }
      </div>
      <div amsDrawerFoot class="conv-foot">
        <ams-button variant="primary" [disabled]="busy() || !blocks().length" (click)="convert()" data-testid="convert-save">تحويل</ams-button>
        <ams-button variant="secondary" [disabled]="busy()" (click)="close()">إلغاء</ams-button>
      </div>
    </ams-drawer>
  `,
  styles: `
    .conv {
      display: grid;
      gap: var(--s4);
    }
    .conv-block {
      display: grid;
      gap: var(--s3);
      padding: var(--s3);
      border: 1px solid var(--border);
      border-radius: var(--r-card);
    }
    .conv-facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--s1) var(--s3);
      margin: 0;
      color: var(--text-2);
    }
    .conv-facts dd {
      margin: 0;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .conv-after {
      display: grid;
      gap: var(--s1);
    }
    .conv-after__label {
      font-size: var(--fs-label);
      color: var(--text-3);
    }
    .conv-foot {
      display: flex;
      gap: var(--s2);
    }
    .num {
      font-family: var(--font-num);
      direction: ltr;
      unicode-bidi: isolate;
    }
  `,
})
export class ExpenseToNeeds {
  private readonly api = inject(NeedsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly familyId = input.required<string>();
  readonly lines = input<readonly MoneyLine[]>([]);
  readonly people = input<readonly FamilyMemberDto[]>([]);
  readonly tree = input<readonly NeedCategoryNode[]>([]);
  readonly converted = output<void>();

  private readonly fieldGroups = viewChildren(NeedFields);
  protected readonly afterOptions: readonly SegmentOption[] = [
    { value: 'Keep', label: 'يبقى قائمًا' },
    { value: 'CompleteNow', label: 'يُعلَّم مكتملًا الآن' },
    { value: 'CompleteWithNeed', label: 'يكتمل عند اكتمال الاحتياج' },
  ];
  protected readonly blocks = signal<readonly Block[]>([]);
  protected readonly busy = signal(false);
  protected readonly tried = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly rowErrors = signal<Readonly<Record<number, string>>>({});

  /** Each opening starts one block per line: a finance need for the line's person and amount, the note as description. */
  private readonly reset = effect(() => {
    if (!this.open()) return;
    const lines = this.lines();
    untracked(() => {
      this.blocks.set(
        lines.map((line) => ({
          line,
          draft: { ...EMPTY_NEED_DRAFT, type: 'Finance', beneficiaryId: line.beneficiaryId ?? '', amount: line.amount, description: line.note ?? '' },
          afterConvert: 'CompleteWithNeed',
        })),
      );
      this.tried.set(false);
      this.error.set(null);
      this.rowErrors.set({});
    });
  });

  protected readonly anyErrors = computed(() => this.blocks().some((b) => Object.keys(this.errorsOf(b)).length > 0));

  protected errorsOf(b: Block): Readonly<Record<string, string>> {
    return draftErrors(b.draft, { amountHidden: false });
  }

  protected fmt(v: number): string {
    return money(v);
  }

  protected setDraft(i: number, draft: NeedDraft): void {
    this.blocks.update((bs) => bs.map((b, k) => (k === i ? { ...b, draft } : b)));
  }

  protected setAfter(i: number, afterConvert: AfterConvert): void {
    this.blocks.update((bs) => bs.map((b, k) => (k === i ? { ...b, afterConvert } : b)));
  }

  protected close(): void {
    this.open.set(false);
  }

  protected async convert(): Promise<void> {
    this.tried.set(true);
    this.rowErrors.set({});
    if (this.anyErrors()) {
      this.error.set('أكمل الحقول المطلوبة في كل مصروف.');
      return;
    }
    const groups = this.fieldGroups();
    const body = this.blocks().map((b, i) => ({
      expenseLineId: b.line.id,
      need: inputOf(b.draft, groups[i]?.lendable() ?? false),
      afterConvert: b.afterConvert,
    }));
    this.busy.set(true);
    this.error.set(null);
    try {
      const made = await firstValueFrom(this.api.convertExpenses(this.familyId(), body));
      this.toast.show(`تم تحويل ${made.length} مصروف إلى احتياج: ${made.map((m) => m.number).join('، ')}`, 'success');
      this.open.set(false);
      this.converted.emit();
    } catch (e: unknown) {
      if (!(e instanceof HttpErrorResponse)) {
        this.error.set('حدث خطأ.');
        return;
      }
      const rows = (e.error as { rows?: readonly ConvertRefusedRow[] } | null)?.rows;
      if (Array.isArray(rows) && rows.length) {
        const detail = this.errorDisplay.messageFor(e);
        const map: Record<number, string> = {};
        for (const r of rows) map[r.index] = ROW_TEXT[r.code] ?? detail;
        this.rowErrors.set(map);
        this.error.set('لم يُحوَّل أي مصروف: صحّح المصروفات المعلَّمة ثم أعد المحاولة.');
      } else {
        this.error.set(this.errorDisplay.messageFor(e));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
