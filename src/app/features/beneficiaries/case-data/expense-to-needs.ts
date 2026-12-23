import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { catchError, firstValueFrom, of, switchMap } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, qty } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { MoneyLine } from '@data/beneficiaries/models/case-data.model';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import type { AfterConvert, ConvertRefusedRow, NeedCategoryNode, NeedCreated, NeedItemStock, NeedPressDocument, NeedPressKind, NeedPressPlan } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type { AccountLookupItem, CategoryLookupItem } from '@data/finance/models/finance-lookup.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsPill } from '@ui/pill/pill';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { arabicIncludes } from '@util/arabic-normalize';
import { enumOptions } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { docTypeAr, documentLink, mayPress } from '../needs/need-actions';
import { draftErrors, inputOf, NeedFields, type NeedDraft } from '../needs/need-fields';
import { NeedPressRunner } from '../needs/need-press';
import { type MadeRow, NeedPressFinish } from '../needs/need-press-finish';
import { fileAsk, mayAttach, planKey, planNeedIds, takeFile } from '../needs/need-press-plan';
import { categoryOptions, changedFields, type ExpenseRow, planEffect, rowDraft, type RowEffect, type SharedFields } from './expense-plan';

type Stage = 'form' | 'running' | 'files' | 'result';

/** The needs «حفظ وتنفيذ» has saved and is about to execute. */
interface Saved {
  readonly needs: readonly NeedCreated[];
  readonly views: readonly RowView[];
  /** The needs the caller may execute, per route. */
  readonly kinds: ReadonlyMap<NeedPressKind, readonly string[]>;
  /** Why a need stays saved only. */
  readonly why: ReadonlyMap<string, string>;
  /** The stock documents the server plans for them (their required file is read from here). */
  readonly plans: ReadonlyMap<NeedPressKind, readonly NeedPressPlan[]>;
}

/** One expense as the window shows it. */
interface RowView {
  readonly row: ExpenseRow;
  readonly draft: NeedDraft;
  readonly after: AfterConvert;
  readonly errors: Readonly<Record<string, string>>;
  readonly effect: RowEffect | undefined;
}
interface KeptNeed {
  readonly need: NeedCreated;
  readonly what: string;
  readonly why: string;
}

const NO_SHARED: SharedFields = { categoryId: '', accountId: '', expenseCategoryId: '', priority: 'Normal', afterConvert: 'Keep' };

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
 * «تحويل إلى احتياج» (association_docs #19): one or many of a family's expenses become needs, and with «حفظ وتنفيذ» finished
 * documents, in one window.
 * - The need category, account, spending category, priority and what happens to the expense are chosen once; each expense
 *   shows its person, amount and note, and «تغيير» opens every field of its own need. A type's usual category is suggested.
 * - The expense stays active unless the user says otherwise: a need covers one payment of a monthly expense.
 * - The effect (balance or free stock, before → after) is part of the form, so no second window opens (`planEffect`; the
 *   server decides again at the press).
 * - The needs are saved first, all or nothing; a refusal shows under its expense (`extensions.rows`). Then they are executed:
 *   one that can't be stays saved, with the reason, in the result shown here.
 * - A stock document that only a file keeps from being finished (the proof of an issue, the pledge of a lending) asks for
 *   it here, between the save and the execution (association_docs #36): with the file the document is finished, without it
 *   the Draft waits. The server's plan says which documents ask; a money need asks for none.
 */
@Component({
  selector: 'app-expense-to-needs',
  imports: [AmsButton, AmsDrawer, AmsEntityPicker, AmsField, AmsFileDrop, AmsPill, AmsSegmented, NeedFields],
  template: `
    <ams-drawer sizeKey="expense-to-needs" [open]="open()" [title]="title()" [pageLink]="null" (closed)="close()">
      <div class="conv" data-testid="expense-to-needs">
        @if (stage() === 'result') {
          @if (made().length) {
            <ul class="conv-list" data-testid="convert-made">
              @for (m of made(); track m.doc.id) {
                <li class="conv-done">
                  <span class="conv-done__name">{{ docName(m.doc.docType) }} <bdi dir="ltr">{{ m.doc.number }}</bdi></span>
                  <ams-pill [variant]="m.doc.status === 'Draft' ? 'warning' : 'success'">{{ m.doc.status === 'Draft' ? 'مسودة تنتظر الإكمال' : 'تم' }}</ams-pill>
                  @if (mayOpen(m.doc)) {
                    <ams-button variant="ghost" size="sm" (click)="openDocument(m.doc)" data-testid="convert-open-doc">فتح</ams-button>
                  }
                  @if (m.problem) {
                    <small class="muted conv-wide" role="alert" data-testid="convert-file-problem">بقي المستند مسودة: {{ m.problem }}</small>
                  }
                </li>
              }
            </ul>
          } @else {
            <p role="alert">حُفظت الاحتياجات ولم يُنفَّذ أي منها.</p>
          }
          @if (kept().length) {
            <h3 class="conv-h">محفوظ ولم يُنفَّذ ({{ kept().length }})</h3>
            <ul class="conv-list" data-testid="convert-kept">
              @for (k of kept(); track k.need.id) {
                <li class="conv-block">
                  <span class="conv-done">
                    <span class="conv-done__name">{{ k.what }} · <bdi dir="ltr">{{ k.need.number }}</bdi></span>
                    <ams-button variant="ghost" size="sm" (click)="openNeed(k.need.id)">فتح الاحتياج</ams-button>
                  </span>
                  <small class="muted">{{ k.why }}</small>
                </li>
              }
            </ul>
          }
        } @else if (asks().length) {
          <p class="conv-hint" role="status" data-testid="convert-saved">حُفظت الاحتياجات ({{ savedNumbers() }}). أرفق الملف المطلوب لإنهاء المستند الآن؛ بلا الملف يبقى المستند مسودة.</p>
          @for (p of asks(); track key(p)) {
            <section class="conv-block" data-testid="convert-file" [attr.aria-label]="docName(p.docType)">
              <header class="conv-done">
                <span class="conv-done__name"><b>{{ docName(p.docType) }}</b> · {{ planWhat(p) }}</span>
                <ams-pill [variant]="files().has(key(p)) ? 'success' : 'warning'" data-testid="convert-file-state">{{ files().has(key(p)) ? 'يُنهى الآن' : 'يبقى مسودة بلا الملف' }}</ams-pill>
              </header>
              <ams-file-drop [label]="fileLabel(p)" [disabled]="busy()" (fileSelected)="setFile(p, $event)" (cleared)="setFile(p, null)" />
            </section>
          }
        } @else {
          @if (skipped().length) {
            <p class="muted" role="status" data-testid="convert-skipped">مستبعد لوجود احتياج مفتوح: {{ skipped().join('، ') }}.</p>
          }
          <section class="conv-block" aria-label="حقول مشتركة" data-testid="convert-shared">
            <h3 class="conv-h">{{ rows().length > 1 ? 'تُطبَّق على كل المصروفات' : 'بيانات الاحتياج' }}</h3>
            <div class="conv-grid">
              <ams-field
                label="التصنيف"
                kind="select"
                [optional]="true"
                emptyLabel="المقترح لنوع المصروف"
                [options]="sharedCategories()"
                [disabled]="busy()"
                [value]="shared().categoryId"
                (valueChange)="share({ categoryId: $event ?? '' })"
                data-testid="convert-category"
              />
              @if (seesMoney()) {
                <ams-entity-picker
                  label="الحساب"
                  placeholder="ابحث باسم الحساب أو رقمه…"
                  [options]="accountOptions()"
                  [selectedLabel]="accountLabel()"
                  [value]="shared().accountId || null"
                  [disabled]="busy()"
                  (valueChange)="share({ accountId: $event ?? '' })"
                  (searchChanged)="accountQuery.set($event)"
                  data-testid="convert-account"
                />
                <ams-field
                  label="بند المصروف"
                  kind="select"
                  [options]="spendingOptions()"
                  [disabled]="busy()"
                  [value]="shared().expenseCategoryId"
                  (valueChange)="share({ expenseCategoryId: $event ?? '' })"
                  data-testid="convert-spending"
                />
              } @else {
                <p class="muted conv-hint" data-testid="convert-account-fixed">الحساب: {{ defaults()?.accountNameAr ?? 'لم يُحدَّد حساب افتراضي؛ يبقى الاحتياج بانتظار المالية' }}</p>
              }
              <ams-field label="الأولوية" kind="select" [options]="priorityOptions" [disabled]="busy()" [value]="shared().priority" (valueChange)="setPriority($event)" data-testid="convert-priority" />
            </div>
            <div class="conv-after">
              <span class="conv-after__label">المصروف بعد التحويل</span>
              <ams-segmented label="المصروف بعد التحويل" [options]="afterOptions" [disabled]="busy()" [value]="shared().afterConvert" (valueChange)="setAfter(null, $event)" data-testid="convert-after" />
            </div>
          </section>

          @for (v of views(); track v.row.line.id; let i = $index) {
            <section class="conv-block" [attr.data-testid]="'convert-block-' + i" [attr.aria-label]="'المصروف ' + v.row.line.typeAr">
              <header class="conv-done">
                <span class="conv-done__name">
                  <b>{{ v.row.line.typeAr }}</b> · {{ personName(v.draft) }}
                  @if (v.row.line.note) {
                    <span class="muted">· {{ v.row.line.note }}</span>
                  }
                </span>
                <bdi class="conv-num">{{ asksOf(v.draft) }}</bdi>
                <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="toggle(v.row.line.id)" [attr.data-testid]="'convert-edit-' + i">{{ expanded().has(v.row.line.id) ? 'إخفاء' : 'تغيير' }}</ams-button>
              </header>
              @if (!expanded().has(v.row.line.id)) {
                <small class="muted" [attr.data-testid]="'convert-category-' + i">{{ categoryPath(v.draft.categoryId) ?? 'بلا تصنيف' }}</small>
              } @else {
                <app-need-fields
                  [draft]="v.draft"
                  (draftChange)="setDraft(i, v.draft, $event)"
                  [people]="people()"
                  [tree]="tree()"
                  [errors]="tried() ? v.errors : {}"
                  [disabled]="busy()"
                  [showPriority]="true"
                />
                <ams-field label="ملاحظة" [optional]="true" [disabled]="busy()" [value]="v.draft.description" (valueChange)="setDraft(i, v.draft, { description: $any($event) ?? '' })" [attr.data-testid]="'convert-note-' + i" />
                @if (rows().length > 1) {
                  <div class="conv-after">
                    <span class="conv-after__label">هذا المصروف بعد التحويل</span>
                    <ams-segmented label="هذا المصروف بعد التحويل" [options]="afterOptions" [disabled]="busy()" [value]="v.after" (valueChange)="setAfter(i, $event)" [attr.data-testid]="'convert-after-' + i" />
                  </div>
                }
              }
              @if (rowErrors()[i] ?? (tried() ? firstError(v) : null); as msg) {
                <p class="inline-error" role="alert" [attr.data-testid]="'convert-error-' + i">{{ msg }}</p>
              }
            </section>
          }

          @if (canExecute()) {
            <section class="conv-block" aria-label="أثر التنفيذ" data-testid="convert-effect">
              <h3 class="conv-h">ماذا سيحدث عند «حفظ وتنفيذ»؟</h3>
              @for (a of effectOf().accounts; track a.id) {
                <dl class="conv-effect">
                  <div><dt>الحساب</dt><dd>{{ a.nameAr }}</dd></div>
                  <div><dt>قبل</dt><dd class="conv-num">{{ fmt(a.before) }}</dd></div>
                  <div><dt>يُصرف</dt><dd class="conv-num">{{ fmt(a.before - a.after) }}</dd></div>
                  <div><dt>بعد</dt><dd class="conv-num">{{ fmt(a.after) }}</dd></div>
                </dl>
              }
              @for (s of effectOf().stock; track s.itemId + s.warehouseId) {
                <dl class="conv-effect">
                  <div><dt>الصنف</dt><dd>{{ itemName(s.itemId) }}</dd></div>
                  <div><dt>المتاح قبل</dt><dd>{{ amountOf(s.itemId, s.before) }}</dd></div>
                  <div><dt>بعد</dt><dd>{{ amountOf(s.itemId, s.after) }}</dd></div>
                </dl>
              }
              @if (keptRows().length) {
                <ul class="conv-list" data-testid="convert-will-keep">
                  @for (v of keptRows(); track v.row.line.id) {
                    <li class="muted">{{ v.row.line.typeAr }} · {{ asksOf(v.draft) }}: يُحفظ دون تنفيذ — {{ v.effect?.kept }}.</li>
                  }
                </ul>
              }
            </section>
          }
        }
        @if (error(); as e) {
          <p class="inline-error" role="alert" data-testid="convert-error">{{ e }}</p>
        }
      </div>
      <div amsDrawerFoot class="conv-foot">
        @if (stage() === 'result') {
          <ams-button variant="primary" (click)="close()" data-testid="convert-done">تم</ams-button>
        } @else if (asks().length) {
          <ams-button variant="primary" [disabled]="busy()" (click)="pressSaved()" data-testid="convert-press">{{ busy() ? 'جارٍ التنفيذ…' : 'تنفيذ' }}</ams-button>
          <ams-button variant="ghost" [disabled]="busy()" (click)="close()" data-testid="convert-leave">إغلاق دون تنفيذ</ams-button>
        } @else {
          @if (canExecute()) {
            <ams-button variant="primary" [disabled]="busy() || !rows().length" (click)="save(true)" data-testid="convert-execute">{{ busy() ? 'جارٍ التنفيذ…' : 'حفظ وتنفيذ' }}</ams-button>
          }
          <ams-button [variant]="canExecute() ? 'secondary' : 'primary'" [disabled]="busy() || !rows().length" (click)="save(false)" data-testid="convert-save">حفظ كاحتياج</ams-button>
          <ams-button variant="ghost" [disabled]="busy()" (click)="close()">إلغاء</ams-button>
        }
      </div>
    </ams-drawer>
  `,
  styles: `
    .conv,
    .conv-list {
      display: grid;
      gap: var(--s3);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .conv-block {
      display: grid;
      gap: var(--s3);
      min-width: 0;
      padding: var(--s3);
      border: 1px solid var(--border);
      border-radius: var(--r-card);
    }
    .conv-h {
      margin: 0;
      font-size: var(--fs-label);
      color: var(--text-2);
    }
    .conv-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      gap: var(--s3);
    }
    .conv-hint {
      margin: 0;
    }
    .conv-done {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s2);
    }
    .conv-done__name {
      flex: 1 1 auto;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .conv-wide {
      flex: 1 1 100%;
    }
    .conv-effect {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s2) var(--s5);
      margin: 0;
    }
    .conv-effect dt,
    .conv-after__label {
      font-size: var(--fs-label);
      color: var(--text-2);
    }
    .conv-effect dd {
      margin: 0;
      font-weight: 700;
    }
    .conv-num {
      font-variant-numeric: tabular-nums;
    }
    .conv-after {
      display: grid;
      gap: var(--s1);
    }
    .conv-foot {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s2);
    }
    .muted {
      color: var(--text-2);
    }
  `,
})
export class ExpenseToNeeds {
  private readonly api = inject(NeedsApiService);
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly router = inject(Router);
  private readonly runner = inject(NeedPressRunner);
  private readonly finisher = inject(NeedPressFinish);
  private readonly toast = inject(ToastBus);
  private readonly has = (p: string): boolean => this.permissions.has(p);

  readonly open = model(false);
  readonly familyId = input.required<string>();
  readonly lines = input<readonly MoneyLine[]>([]);
  readonly people = input<readonly FamilyMemberDto[]>([]);
  readonly tree = input<readonly NeedCategoryNode[]>([]);
  /** Expense type → the need category it suggests. */
  readonly suggested = input<ReadonlyMap<string, string>>(new Map());
  /** Selected expenses left out because a need of theirs is still open. */
  readonly skipped = input<readonly string[]>([]);
  readonly converted = output<void>();
  readonly needOpened = output<string>();

  protected readonly afterOptions: readonly SegmentOption[] = [
    { value: 'Keep', label: 'يبقى قائمًا' },
    { value: 'CompleteNow', label: 'يُعلَّم مكتملًا الآن' },
    { value: 'CompleteWithNeed', label: 'يكتمل عند اكتمال الاحتياج' },
  ];
  protected readonly priorityOptions: readonly FieldOption[] = enumOptions('needPriority');

  protected readonly stage = signal<Stage>('form');
  protected readonly busy = computed(() => this.stage() === 'running');
  protected readonly shared = signal<SharedFields>(NO_SHARED);
  protected readonly rows = signal<readonly ExpenseRow[]>([]);
  protected readonly expanded = signal<ReadonlySet<string>>(new Set());
  protected readonly tried = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly rowErrors = signal<Readonly<Record<number, string>>>({});
  protected readonly made = signal<readonly MadeRow[]>([]);
  protected readonly kept = signal<readonly KeptNeed[]>([]);
  private readonly saved = signal<Saved | null>(null);
  protected readonly files = signal<ReadonlyMap<string, File>>(new Map());
  /** The planned documents that wait for a file the caller may upload; while there are any, the window asks for them. */
  protected readonly asks = computed<readonly NeedPressPlan[]>(() => {
    const saved = this.saved();
    return saved && this.stage() !== 'result' ? [...saved.plans.values()].flatMap((plans) => plans.filter((p) => mayAttach(p, this.has))) : [];
  });
  protected readonly savedNumbers = computed(() => (this.saved()?.needs ?? []).map((n) => n.number).join('، '));

  protected readonly title = computed(() => (this.stage() === 'result' ? 'النتيجة' : this.asks().length ? 'الملفات المطلوبة' : `تحويل إلى احتياج (${this.rows().length})`));

  /** Each opening starts clean: every expense a money need of its own person and amount, the expense staying active. */
  private readonly reset = effect(() => {
    if (!this.open()) return;
    const lines = this.lines();
    untracked(() => {
      this.rows.set(lines.map((line) => ({ line, own: {}, ownAfter: null })));
      this.shared.set(NO_SHARED);
      this.expanded.set(new Set());
      this.stage.set('form');
      this.tried.set(false);
      this.error.set(null);
      this.rowErrors.set({});
      this.made.set([]);
      this.kept.set([]);
      this.saved.set(null);
      this.files.set(new Map());
    });
  });

  // ─── what the form reads, on each opening ─────────────────────────────────────────────────────────────────────
  protected readonly seesMoney = computed(() => this.permissions.has(FinancePermissions.Transactions.View));
  protected readonly defaults = toSignal(
    toObservable(this.open).pipe(switchMap((open) => (open ? this.api.defaults().pipe(catchError(() => of(null))) : of(null)))),
    { initialValue: null },
  );
  private readonly accounts = toSignal(
    toObservable(computed(() => this.open() && this.seesMoney())).pipe(
      switchMap((on) => (on ? this.lookups.accounts().pipe(catchError(() => of<readonly AccountLookupItem[]>([]))) : of<readonly AccountLookupItem[]>([]))),
    ),
    { initialValue: [] as readonly AccountLookupItem[] },
  );
  private readonly spending = toSignal(
    toObservable(computed(() => this.open() && this.seesMoney())).pipe(
      switchMap((on) => (on ? this.lookups.categories({ direction: 'Expense' }).pipe(catchError(() => of<readonly CategoryLookupItem[]>([]))) : of<readonly CategoryLookupItem[]>([]))),
    ),
    { initialValue: [] as readonly CategoryLookupItem[] },
  );
  /** The defaults fill the shared account and spending category once they arrive; a choice already made stays. */
  private readonly fill = effect(() => {
    const d = this.defaults();
    if (!d) return;
    untracked(() => this.shared.update((s) => ({ ...s, accountId: s.accountId || (this.seesMoney() ? (d.accountId ?? '') : ''), expenseCategoryId: s.expenseCategoryId || (this.seesMoney() ? (d.expenseCategoryId ?? '') : '') })));
  });

  protected readonly accountQuery = signal('');
  protected readonly accountOptions = computed<readonly EntityPickerOption[]>(() => {
    const q = this.accountQuery().trim();
    return this.accounts()
      .filter((a) => !q || arabicIncludes(a.nameAr, q) || a.number.includes(q))
      .slice(0, 30)
      .map((a) => ({ id: a.id, label: `${a.nameAr} — ${a.fundNameAr}` }));
  });
  protected readonly accountLabel = computed(() => {
    const id = this.shared().accountId;
    return this.accounts().find((a) => a.id === id)?.nameAr ?? (id && id === this.defaults()?.accountId ? this.defaults()?.accountNameAr : null) ?? null;
  });
  protected readonly spendingOptions = computed<readonly FieldOption[]>(() => {
    const out = this.spending().map((c) => ({ value: c.id, label: c.nameAr }));
    const d = this.defaults();
    if (d?.expenseCategoryId && !out.some((o) => o.value === d.expenseCategoryId)) out.unshift({ value: d.expenseCategoryId, label: d.expenseCategoryNameAr ?? '—' });
    return out;
  });

  // ─── the expenses ─────────────────────────────────────────────────────────────────────────────────────────────
  private readonly categories = computed(() => categoryOptions(this.tree()));
  protected readonly sharedCategories = computed<readonly FieldOption[]>(() => this.categories().map((c) => ({ value: c.id, label: c.path })));
  private readonly drafts = computed(() => this.rows().map((r) => rowDraft(r, this.shared(), this.suggested(), this.categories(), this.people())));

  private readonly items = computed(() => [...new Set(this.drafts().filter((d) => d.type === 'Inventory' && d.itemId).map((d) => d.itemId))].sort().join());
  private readonly stock = toSignal(
    toObservable(this.items).pipe(
      switchMap((ids) => (ids ? this.api.stock(ids.split(',')).pipe(catchError(() => of<readonly NeedItemStock[]>([]))) : of<readonly NeedItemStock[]>([]))),
    ),
    { initialValue: [] as readonly NeedItemStock[] },
  );
  private readonly lendable = (itemId: string): boolean => this.reference.items().get(itemId)?.isLendable ?? false;
  private readonly may = (kind: NeedPressKind): boolean => mayPress(kind, this.has);

  protected readonly effectOf = computed(() =>
    planEffect(this.drafts(), {
      mayPress: this.may,
      lendable: this.lendable,
      accounts: this.accounts(),
      defaultAccountId: this.defaults()?.accountId ?? null,
      defaultWarehouseId: this.defaults()?.warehouseId ?? null,
      stock: this.stock(),
    }),
  );
  protected readonly views = computed<readonly RowView[]>(() =>
    this.rows().map((row, i) => {
      const draft = this.drafts()[i];
      return { row, draft, after: row.ownAfter ?? this.shared().afterConvert, errors: draftErrors(draft, { amountHidden: false }), effect: this.effectOf().rows[i] };
    }),
  );
  protected readonly keptRows = computed(() => this.views().filter((v) => v.effect?.kept));
  /** «حفظ وتنفيذ» is for who may execute at least one of these needs. */
  protected readonly canExecute = computed(() => this.effectOf().rows.some((r) => this.may(r.kind)));

  protected share(p: Partial<SharedFields>): void {
    this.shared.update((s) => ({ ...s, ...p }));
  }
  protected setPriority(v: string | number | null): void {
    this.share({ priority: v === 'Urgent' ? 'Urgent' : 'Normal' });
  }
  protected setAfter(i: number | null, value: string): void {
    if (value !== 'Keep' && value !== 'CompleteNow' && value !== 'CompleteWithNeed') return;
    if (i === null) this.share({ afterConvert: value });
    else this.rows.update((rows) => rows.map((r, k) => (k === i ? { ...r, ownAfter: value } : r)));
  }
  protected setDraft(i: number, before: NeedDraft, change: Partial<NeedDraft>): void {
    const own = changedFields(before, { ...before, ...change });
    this.rows.update((rows) => rows.map((r, k) => (k === i ? { ...r, own: { ...r.own, ...own } } : r)));
  }
  protected toggle(id: string): void {
    const next = new Set(this.expanded());
    if (!next.delete(id)) next.add(id);
    this.expanded.set(next);
  }

  // ─── saving, then executing ───────────────────────────────────────────────────────────────────────────────────
  protected async save(execute: boolean): Promise<void> {
    if (this.busy()) return;
    this.tried.set(true);
    this.rowErrors.set({});
    this.error.set(null);
    const views = this.views();
    if (views.some((v) => Object.keys(v.errors).length)) {
      this.error.set('أكمل الحقول المطلوبة في المصروفات المعلَّمة.');
      return;
    }
    this.stage.set('running');
    let needs: readonly NeedCreated[];
    try {
      needs = await firstValueFrom(
        this.api.convertExpenses(this.familyId(), views.map((v) => ({ expenseLineId: v.row.line.id, need: inputOf(v.draft, this.lendable(v.draft.itemId)), afterConvert: v.after }))),
      );
    } catch (e: unknown) {
      this.refused(e);
      this.stage.set('form');
      return;
    }
    if (!execute) {
      this.toast.show(`تم حفظ ${needs.length} احتياج: ${needs.map((n) => n.number).join('، ')}`, 'success');
      this.open.set(false);
      this.converted.emit();
      return;
    }
    const saved = await this.plan(needs, views);
    this.saved.set(saved);
    if (this.asks().length) this.stage.set('files');
    else await this.execute(saved);
  }

  /** «تنفيذ» of the file step: the saved needs are executed with whatever files were chosen. */
  protected async pressSaved(): Promise<void> {
    const saved = this.saved();
    if (!saved || this.stage() !== 'files') return;
    this.stage.set('running');
    await this.execute(saved);
  }

  /** The saved needs by route, and what the server plans for the stock ones: a plan tells which document asks for a file. */
  private async plan(needs: readonly NeedCreated[], views: readonly RowView[]): Promise<Saved> {
    const kinds = new Map<NeedPressKind, string[]>();
    const why = new Map<string, string>();
    needs.forEach((n, i) => {
      const kind = views[i].effect?.kind ?? 'spend';
      if (this.may(kind)) kinds.set(kind, [...(kinds.get(kind) ?? []), n.id]);
      else why.set(n.id, kind === 'spend' ? 'ينفّذه من يملك صلاحية المصروفات.' : 'ينفّذه من يملك صلاحية المخزن.');
    });
    const plans = new Map<NeedPressKind, readonly NeedPressPlan[]>();
    for (const [kind, ids] of kinds) {
      if (kind === 'spend') continue;
      try {
        plans.set(kind, (await firstValueFrom(this.api.preview(kind, ids))).planned);
      } catch {
        // No plan, no file asked: the press itself reports what is wrong.
      }
    }
    return { needs, views, kinds, why, plans };
  }

  /** The saved needs are pressed kind by kind; whatever is refused stays saved, with the server's reason. A Draft left
   *  waiting for the file chosen here is finished with it. */
  private async execute(saved: Saved): Promise<void> {
    const { needs, views } = saved;
    const why = new Map(saved.why);
    const files = new Map(this.files());
    const made: MadeRow[] = [];
    this.runner.busy.set(true);
    try {
      for (const [kind, ids] of saved.kinds) {
        try {
          const r = await firstValueFrom(this.api.press(kind, ids));
          for (const doc of r.made) made.push(await this.finisher.finish(doc, doc.status === 'Draft' ? takeFile(doc, saved.plans.get(kind) ?? [], files) : null));
          for (const x of r.refused) why.set(x.needId, x.detail);
        } catch (e: unknown) {
          const detail = this.message(e);
          for (const id of ids) why.set(id, detail);
        }
      }
    } finally {
      this.runner.busy.set(false);
    }
    this.made.set(made);
    this.kept.set(needs.flatMap((need, i) => (why.has(need.id) ? [{ need, what: `${views[i].row.line.typeAr} · ${this.asksOf(views[i].draft)}`, why: why.get(need.id) ?? '' }] : [])));
    this.stage.set('result');
    this.converted.emit();
  }

  protected setFile(p: NeedPressPlan, file: File | null): void {
    this.files.update((m) => {
      const next = new Map(m);
      if (file) next.set(planKey(p), file);
      else next.delete(planKey(p));
      return next;
    });
  }

  private refused(e: unknown): void {
    const rows = e instanceof HttpErrorResponse ? (e.error as { rows?: readonly ConvertRefusedRow[] } | null)?.rows : undefined;
    if (!Array.isArray(rows) || !rows.length) {
      this.error.set(this.message(e));
      return;
    }
    const detail = this.message(e);
    this.rowErrors.set(Object.fromEntries((rows as readonly ConvertRefusedRow[]).map((r) => [r.index, ROW_TEXT[r.code] ?? detail])));
    this.error.set('لم يُحفظ أي احتياج: صحّح المصروفات المعلَّمة ثم أعد المحاولة.');
  }

  private message(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errorDisplay.messageFor(e) : 'حدث خطأ.';
  }

  /** Leaving the file step keeps the needs: they are saved, only not executed. */
  protected close(): void {
    if (this.busy()) return;
    if (this.stage() === 'files') {
      this.toast.show(`تم حفظ ${this.saved()?.needs.length ?? 0} احتياج دون تنفيذ: ${this.savedNumbers()}`, 'success');
      this.converted.emit();
    }
    this.open.set(false);
  }
  protected openNeed(id: string): void {
    this.open.set(false);
    this.needOpened.emit(id);
  }
  protected openDocument(doc: NeedPressDocument): void {
    const link = documentLink(doc.docType, doc.id, this.has);
    if (!link) return;
    this.open.set(false);
    void this.router.navigate([link.path], { queryParams: link.query ?? {} });
  }
  protected mayOpen(doc: NeedPressDocument): boolean {
    return documentLink(doc.docType, doc.id, this.has) !== null;
  }

  // ─── text ─────────────────────────────────────────────────────────────────────────────────────────────────────
  protected fmt(v: number): string {
    return money(v);
  }
  protected docName(docType: string): string {
    return docTypeAr(docType);
  }
  protected key(p: NeedPressPlan): string {
    return planKey(p);
  }
  protected fileLabel(p: NeedPressPlan): string {
    return fileAsk(p);
  }
  /** The expenses a planned document is made for. */
  protected planWhat(p: NeedPressPlan): string {
    const saved = this.saved();
    if (!saved) return '';
    const ids = planNeedIds(p);
    return saved.needs.flatMap((n, i) => (ids.includes(n.id) ? [`${saved.views[i].row.line.typeAr} · ${this.asksOf(saved.views[i].draft)}`] : [])).join('، ');
  }
  protected itemName(id: string): string {
    return this.reference.items().get(id)?.nameAr ?? '—';
  }
  protected amountOf(itemId: string, v: number): string {
    return qty(v, this.reference.items().get(itemId)?.unitNameAr);
  }
  protected asksOf(d: NeedDraft): string {
    if (d.type === 'Finance') return money(d.amount);
    return d.itemId ? `${this.itemName(d.itemId)} · ${this.amountOf(d.itemId, d.quantity ?? 0)}` : 'صنف من المخزن';
  }
  protected personName(d: NeedDraft): string {
    return d.beneficiaryId ? (this.people().find((p) => p.id === d.beneficiaryId)?.fullNameAr ?? '—') : 'الأسرة كلها';
  }
  protected categoryPath(id: string): string | null {
    return this.categories().find((c) => c.id === id)?.path ?? null;
  }
  protected firstError(v: RowView): string | null {
    return Object.values(v.errors)[0] ?? null;
  }
}
