import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { familyErrorCode } from '../family-errors';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { ATTACHMENT_EXTENSIONS, ATTACHMENT_MAX_MB } from '@data/beneficiaries/models/beneficiary.model';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import {
  NEED_FREQUENCY_LABELS,
  NEED_LINE_STATUS_LABELS,
  NEED_PRIORITY_LABELS,
  type AddNeedLineResult,
  type Need,
  type NeedCategoryNode,
  type NeedFrequency,
  type NeedLine,
  type NeedLineStatus,
  type NeedPriority,
} from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsFormWizard, AmsWizardStep, type WizardErrorTarget, type WizardErrors, type WizardStep } from '@ui/form-wizard/form-wizard';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { isMoney } from '@util/money';
import { ToastBus } from '@util/toast-bus';
import { ineligibleReason, selectableUnder } from './need-view';
import { safeRxResource } from '@util/safe-resource';

/** What the drawer is open for. */
export type NeedDrawerMode =
  | { readonly kind: 'add'; readonly rootId?: string; readonly beneficiaryId?: string | null }
  | { readonly kind: 'edit'; readonly need: Need; readonly line: NeedLine }
  | { readonly kind: 'status'; readonly need: Need; readonly line: NeedLine }
  | { readonly kind: 'document'; readonly need: Need };

interface LineDraft {
  rootId: string;
  beneficiaryId: string;
  categoryId: string;
  description: string;
  quantity: number | null;
  unit: string;
  unitCost: number | null;
  frequency: NeedFrequency;
  startDate: string;
  neededBy: string;
  providerOrPlace: string;
  priority: NeedPriority;
  /** FC-FIX-2 (R-M1, the prototype): «مفتوح» or «انتظار (غير متاح حاليًا)». */
  status: 'Open' | 'Waiting';
  notes: string;
}

const EMPTY_LINE: LineDraft = {
  rootId: '', beneficiaryId: '', categoryId: '', description: '', quantity: 1, unit: '', unitCost: null, frequency: 'OneTime',
  startDate: '', neededBy: '', providerOrPlace: '', priority: 'Normal', status: 'Open', notes: '',
};

const opts = <K extends string>(labels: Readonly<Record<K, string>>): readonly FieldOption[] =>
  (Object.entries(labels) as [K, string][]).map(([value, label]) => ({ value, label }));

/**
 * FC W3 (plan §5 «الاحتياجات»): the one drawer for a need line — add (root → item under it → for whom, the root's own
 * rules decide «الأسرة» / a person; the item's default unit and cost prefill), edit (the root and the person never change),
 * the status change (a reason for «انتظار» / «ملغى»; with «انتظار» the prompt «نقل المستفيد / الأسرة إلى قائمة الانتظار»),
 * and a need document (type, optional line, date; the family attachments' file rules). Stacks over the family drawer.
 */
@Component({
  selector: 'app-need-drawer',
  imports: [AmsDialog, AmsFormWizard, AmsWizardStep, AmsField, AmsFileDrop],
  template: `
    @let m = mode();
    <!-- RD2 (§5b.2): add / edit a line = the M6 wizard; the status change and a document = M1 dialogs. Fields unchanged. -->
    <ams-form-wizard
      #wz
      [open]="m?.kind === 'add' || m?.kind === 'edit'"
      (openChange)="$event || closed.emit()"
      [mode]="m?.kind === 'edit' ? 'edit' : 'create'"
      [title]="title()"
      [subtitle]="m?.kind === 'edit' ? m.line.categoryPathAr : null"
      [steps]="wizardSteps()"
      [validate]="validate"
      [errorMap]="errorMap"
      [busy]="busy()"
      [dirty]="dirty()"
      testId="need-drawer"
      (saved)="save()"
    >
      <ng-template amsWizardStep="category">
        <div class="need-form">
          <ams-field label="الفئة الرئيسية" kind="select" [disabled]="presetNeed()" [options]="rootOptions()" [value]="draft().rootId" [error]="wz.error('rootId')" (valueChange)="setRoot($any($event) ?? '')" data-testid="need-root" />
          @if (root(); as r) {
            <p class="muted" data-testid="need-root-rules">لمن: {{ r.targetAr }}{{ r.minAge !== null ? ' · من سن ' + r.minAge : '' }}</p>
            @if (r.isSensitive) {
              <p class="muted" data-testid="need-medical-hint">التقرير الطبي والروشتة تُرفع كمستندات للاحتياج بعد الحفظ.</p>
            }
            @if (r.target !== 'Family') {
              <ams-field label="الفرد" kind="select" [disabled]="presetNeed()" [optional]="r.target === 'Either'" [emptyLabel]="r.target === 'Either' ? 'المستفيد' : null" [options]="personOptions()" [value]="draft().beneficiaryId" [error]="wz.error('beneficiaryId')" (valueChange)="patch('beneficiaryId', $any($event) ?? '')" data-testid="need-person" />
              @if (excludedPeople().length) {
                <p class="muted" data-testid="need-excluded">مستبعَد {{ excludedPeople().length }}: {{ excludedText() }}</p>
              }
            }
          }
        </div>
      </ng-template>
      <ng-template amsWizardStep="item">
        <div class="need-form">
          <ams-field label="البند" kind="select" [disabled]="closedEdit()" [options]="categoryOptions()" [value]="draft().categoryId" [error]="wz.error('categoryId')" (valueChange)="setCategory($any($event) ?? '')" data-testid="need-category" />
          <ams-field label="الوصف" [disabled]="closedEdit()" [optional]="true" [value]="draft().description" (valueChange)="patch('description', $any($event) ?? '')" data-testid="need-description" />
        </div>
      </ng-template>
      <ng-template amsWizardStep="qty">
        <div class="need-form">
          <div class="need-grid">
            <ams-field label="الكمية" [disabled]="closedEdit()" kind="number" [step]="0.01" [minValue]="0" [value]="draft().quantity" [error]="wz.error('quantity')" (valueChange)="patch('quantity', $any($event))" data-testid="need-quantity" />
            <ams-field label="الوحدة" [disabled]="closedEdit()" [optional]="true" [value]="draft().unit" (valueChange)="patch('unit', $any($event) ?? '')" />
            <ams-field label="سعر الوحدة (جنيه)" [disabled]="closedEdit()" kind="number" [step]="0.01" [minValue]="0" [value]="draft().unitCost" [error]="wz.error('unitCost')" (valueChange)="patch('unitCost', $any($event))" data-testid="need-unit-cost" />
            <ams-field label="التكرار" [disabled]="closedEdit()" kind="select" [options]="frequencyOptions" [value]="draft().frequency" (valueChange)="patch('frequency', $any($event) ?? 'OneTime')" />
            <ams-field label="الأولوية" [disabled]="closedEdit()" kind="select" [options]="priorityOptions" [value]="draft().priority" (valueChange)="patch('priority', $any($event) ?? 'Normal')" data-testid="need-priority" />
            <ams-field label="منذ" [disabled]="closedEdit()" kind="date" [optional]="true" [value]="draft().startDate" (valueChange)="patch('startDate', $any($event) ?? '')" />
            <ams-field label="مطلوب قبل" [disabled]="closedEdit()" kind="date" [optional]="true" [value]="draft().neededBy" (valueChange)="patch('neededBy', $any($event) ?? '')" />
            <ams-field label="الجهة أو المكان" [disabled]="closedEdit()" [optional]="true" [value]="draft().providerOrPlace" (valueChange)="patch('providerOrPlace', $any($event) ?? '')" />
          </div>
          <p class="muted" data-testid="need-line-total">الإجمالي: <b class="num">{{ lineTotal() }}</b></p>
          @if (m?.kind === 'add') {
            <ams-field label="الحالة" kind="select" [options]="addStatusOptions" [value]="draft().status" (valueChange)="patch('status', $any($event) ?? 'Open')" data-testid="need-add-status" />
            @if (draft().status === 'Waiting') {
              <div class="waiting-prompt" data-testid="need-waiting-prompt">
                <p>هل تريد نقل صاحب الاحتياج إلى قائمة الانتظار أيضًا؟</p>
                @if (draft().beneficiaryId) {
                  <label class="checkbox-row">
                    <input type="checkbox" [checked]="markPerson()" (change)="markPerson.set($any($event.target).checked)" data-testid="need-mark-person" />
                    نقل الفرد إلى قائمة الانتظار
                  </label>
                }
                @if (familyActive()) {
                  <label class="checkbox-row">
                    <input type="checkbox" [checked]="markFamily()" (change)="markFamily.set($any($event.target).checked)" data-testid="need-mark-family" />
                    نقل المستفيد إلى قائمة الانتظار
                  </label>
                }
              </div>
            }
          }
          <ams-field label="ملاحظات" kind="textarea" [optional]="true" [value]="draft().notes" (valueChange)="patch('notes', $any($event) ?? '')" />
        </div>
      </ng-template>
      <ng-template amsWizardStep="review">
        <dl class="review-dl" data-testid="need-review">
          <dt>الفئة الرئيسية</dt>
          <dd>{{ root()?.nameAr ?? '—' }}</dd>
          <dt>البند</dt>
          <dd>{{ categoryText() }}</dd>
          <dt>لمن</dt>
          <dd>{{ personText() }}</dd>
          <dt>الكمية</dt>
          <dd><span dir="ltr">{{ draft().quantity ?? '—' }}</span> {{ draft().unit }}</dd>
          <dt>الإجمالي</dt>
          <dd>{{ lineTotal() }}</dd>
          @if (m?.kind === 'add') {
            <dt>الحالة</dt>
            <dd>{{ draft().status === 'Waiting' ? 'انتظار (غير متاح حاليًا)' : 'مفتوح' }}</dd>
          }
        </dl>
      </ng-template>
    </ams-form-wizard>

    <ams-dialog
      [open]="m?.kind === 'status'"
      (openChange)="$event || closed.emit()"
      [title]="title()"
      [subtitle]="m?.kind === 'status' ? m.line.categoryPathAr : null"
      size="sm"
      [busy]="busy()"
      [dirty]="!!note()"
      testId="need-status-dialog"
      (saved)="save()"
    >
      @if (m?.kind === 'status') {
        <div class="dlg-form" data-testid="need-drawer">
          <p class="muted">الحالة الحالية: {{ m.line.statusAr }}</p>
          <ams-field label="الحالة الجديدة" kind="select" [options]="statusOptions" [value]="status()" (valueChange)="status.set($any($event) ?? 'Open')" data-testid="need-status-select" />
          @if (status() === 'Waiting' || status() === 'Cancelled') {
            <ams-field label="السبب" kind="textarea" [value]="note()" (valueChange)="note.set($any($event) ?? '')" data-testid="need-status-note" />
          } @else {
            <ams-field label="ملاحظة" kind="textarea" [optional]="true" [value]="note()" (valueChange)="note.set($any($event) ?? '')" />
          }
          @if (status() === 'Waiting') {
            <div class="waiting-prompt" data-testid="need-waiting-prompt">
              <p>هل تريد نقل صاحب الاحتياج إلى قائمة الانتظار أيضًا؟</p>
              @if (m.need.beneficiaryId) {
                <label class="checkbox-row">
                  <input type="checkbox" [checked]="markPerson()" (change)="markPerson.set($any($event.target).checked)" data-testid="need-mark-person" />
                  نقل الفرد «{{ m.need.beneficiaryNameAr }}» إلى قائمة الانتظار
                </label>
              }
              @if (familyActive()) {
                <label class="checkbox-row">
                  <input type="checkbox" [checked]="markFamily()" (change)="markFamily.set($any($event.target).checked)" data-testid="need-mark-family" />
                  نقل المستفيد إلى قائمة الانتظار
                </label>
              }
            </div>
          }
          @if (error(); as e) {
            <p class="inline-error" role="alert" data-testid="need-drawer-error">{{ e }}</p>
          }
        </div>
      }
    </ams-dialog>

    <ams-dialog
      [open]="m?.kind === 'document'"
      (openChange)="$event || closed.emit()"
      [title]="title()"
      size="md"
      saveLabel="رفع"
      [busy]="busy()"
      [dirty]="!!file()"
      testId="need-document-dialog"
      (saved)="save()"
    >
      @if (m?.kind === 'document') {
        <div class="dlg-form" data-testid="need-drawer">
          <ams-file-drop [allowedExtensions]="extensions" [maxMb]="maxMb" (fileSelected)="file.set($event)" (cleared)="file.set(null)" data-testid="need-doc-file" />
          <ams-field label="نوع المستند" kind="select" [options]="documentTypeOptions()" [value]="documentTypeId()" (valueChange)="documentTypeId.set($any($event) ?? '')" data-testid="need-doc-type" />
          <ams-field label="البند" kind="select" [optional]="true" [options]="docLineOptions()" [value]="docLineId()" (valueChange)="docLineId.set($any($event) ?? '')" />
          <ams-field label="العنوان" [optional]="true" [value]="docTitle()" (valueChange)="docTitle.set($any($event) ?? '')" />
          <ams-field label="تاريخ المستند" kind="date" [optional]="true" [value]="docDate()" (valueChange)="docDate.set($any($event) ?? '')" />
          <ams-field label="ملاحظة" [optional]="true" [value]="note()" (valueChange)="note.set($any($event) ?? '')" />
          @if (error(); as e) {
            <p class="inline-error" role="alert" data-testid="need-drawer-error">{{ e }}</p>
          }
        </div>
      }
    </ams-dialog>
  `,
  styleUrls: ['../family-shared.scss', './needs.scss'],
})
export class NeedDrawer {
  private readonly api = inject(NeedsApiService);
  private readonly caseApi = inject(CaseDataApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly familyId = input.required<string>();
  readonly familyActive = input(false);
  readonly people = input<readonly FamilyMemberDto[]>([]);
  readonly mode = input<NeedDrawerMode | null>(null);
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly extensions = ATTACHMENT_EXTENSIONS;
  protected readonly maxMb = ATTACHMENT_MAX_MB;
  protected readonly statusOptions = opts<NeedLineStatus>(NEED_LINE_STATUS_LABELS);
  /** The prototype's add-time choice: open, or waiting with the fixed reason «غير متاح حاليًا». */
  protected readonly addStatusOptions: readonly FieldOption[] = [
    { value: 'Open', label: NEED_LINE_STATUS_LABELS.Open },
    { value: 'Waiting', label: 'انتظار (غير متاح حاليًا)' },
  ];
  protected readonly frequencyOptions = opts<NeedFrequency>(NEED_FREQUENCY_LABELS);
  protected readonly priorityOptions = opts<NeedPriority>(NEED_PRIORITY_LABELS);

  private readonly tree = safeRxResource({ stream: () => this.api.pickerTree() });
  private readonly documentTypes = safeRxResource({ stream: () => this.caseApi.picker('document-types') });

  // ─── RD2 (§5b.2, M6/M7): الفئة والفرد · البند · الكمية والتكلفة · المراجعة (edit: no category step) ─────────────
  private readonly wizard = viewChild<AmsFormWizard>('wz');
  protected readonly wizardSteps = computed<readonly WizardStep[]>(() => [
    ...(this.mode()?.kind === 'add' ? [{ key: 'category', title: 'الفئة والفرد' }] : []),
    { key: 'item', title: 'البند' },
    { key: 'qty', title: 'الكمية والتكلفة' },
    { key: 'review', title: 'المراجعة', review: true },
  ]);
  /** M7: the root's rules (eligibility) land on «الفئة والفرد», the item on «البند», the amounts on «الكمية والتكلفة». */
  protected readonly errorMap: Readonly<Record<string, WizardErrorTarget>> = {
    'Need.MinAge': { step: 'category', field: 'beneficiaryId' },
    'Need.SocialStatus': { step: 'category', field: 'beneficiaryId' },
    'Need.TargetBeneficiaryOnly': { step: 'category', field: 'beneficiaryId' },
    'Need.TargetFamilyOnly': { step: 'category', field: 'beneficiaryId' },
    'Need.BeneficiaryNotInFamily': { step: 'category', field: 'beneficiaryId' },
    'NeedLine.BeneficiaryNotActive': { step: 'category', field: 'beneficiaryId' },
    'NeedLine.BeneficiaryNotWaitable': { step: 'qty' },
    'Need.HealthRequired': { step: 'category', field: 'rootId' },
    'Need.RootRequired': { step: 'category', field: 'rootId' },
    'Need.CategoryInactive': { step: 'item', field: 'categoryId' },
    'Need.CategoryNotSelectable': { step: 'item', field: 'categoryId' },
    'NeedLine.QuantityInvalid': { step: 'qty', field: 'quantity' },
    'NeedLine.UnitCostNegative': { step: 'qty', field: 'unitCost' },
    'Need.NotesTooLong': { step: 'qty' },
  };
  protected readonly validate = (key: string): WizardErrors => {
    const d = this.draft();
    const m = this.mode();
    const r = this.root();
    const errs: Record<string, string> = {};
    if (key === 'category') {
      if (!d.rootId) errs['rootId'] = 'اختر الاحتياج.';
      else if (r?.target === 'Beneficiary' && !d.beneficiaryId) errs['beneficiaryId'] = 'اختر الفرد.';
    } else if (key === 'item') {
      if (!d.categoryId) errs['categoryId'] = 'اختر البند.';
    } else if (key === 'qty') {
      if (d.quantity === null || d.quantity <= 0 || !isMoney(d.quantity)) errs['quantity'] = 'الكمية رقم موجب بخانتين عشريتين على الأكثر.';
      if (d.unitCost !== null && !isMoney(d.unitCost)) errs['unitCost'] = 'تكلفة الوحدة رقم غير سالب بخانتين عشريتين على الأكثر.';
    }
    void m;
    return errs;
  };
  private initialDraft = JSON.stringify(EMPTY_LINE);
  protected readonly dirty = computed(() => JSON.stringify(this.draft()) !== this.initialDraft);
  protected readonly categoryText = computed(() => this.categoryOptions().find((o) => o.value === this.draft().categoryId)?.label ?? '—');
  protected readonly personText = computed(() => {
    const id = this.draft().beneficiaryId;
    return id ? (this.people().find((p) => p.id === id)?.fullNameAr ?? '—') : 'المستفيد';
  });

  protected readonly draft = signal<LineDraft>(EMPTY_LINE);
  protected readonly status = signal<NeedLineStatus>('Open');
  protected readonly note = signal('');
  protected readonly markPerson = signal(false);
  protected readonly markFamily = signal(false);
  protected readonly file = signal<File | null>(null);
  protected readonly documentTypeId = signal('');
  protected readonly docLineId = signal('');
  protected readonly docTitle = signal('');
  protected readonly docDate = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    // Reset the form each time the drawer opens for something new.
    effect(() => {
      const m = this.mode();
      untracked(() => this.reset(m));
    });
    // FC-FIX-1: «+ بند» on a need whose root has one item picks it - also when the tree arrives after the drawer opened.
    effect(() => {
      const m = this.mode();
      const roots = this.roots();
      if (m?.kind !== 'add' || !m.rootId) return;
      untracked(() => {
        if (this.draft().categoryId) return;
        const r = roots.find((x) => x.id === m.rootId);
        const only = r ? selectableUnder(r) : [];
        if (only.length === 1) this.setCategory(only[0].node.id);
      });
    });
  }

  /** FC-FIX-2: «+ بند» on an existing need keeps its root and person - the line joins that need. */
  protected readonly presetNeed = computed(() => {
    const m = this.mode();
    return m?.kind === 'add' && !!m.rootId;
  });
  /** FC-FIX-2 (ERD rule 10): a fulfilled or cancelled line is locked except its notes. */
  protected readonly closedEdit = computed(() => {
    const m = this.mode();
    return m?.kind === 'edit' && (m.line.status === 'Fulfilled' || m.line.status === 'Cancelled');
  });
  protected readonly title = computed(() => {
    const m = this.mode();
    if (!m) return '';
    switch (m.kind) {
      case 'add':
        return 'إضافة بند احتياج';
      case 'edit':
        return `تعديل بند — ${m.need.needNumber}`;
      case 'status':
        return `تغيير حالة البند — ${m.need.needNumber}`;
      case 'document':
        return `مستند للاحتياج ${m.need.needNumber}`;
    }
  });

  protected readonly roots = computed(() => ((this.tree.hasValue() ? this.tree.value() : undefined) ?? []).filter((r) => r.isActive));
  protected readonly rootOptions = computed<readonly FieldOption[]>(() => this.roots().map((r) => ({ value: r.id, label: r.isSensitive ? `${r.nameAr} (صحي)` : r.nameAr })));
  /** The root the form works under: chosen (add) or the line's need's root (edit). */
  protected readonly root = computed<NeedCategoryNode | null>(() => {
    const m = this.mode();
    const id = m?.kind === 'edit' ? m.need.rootId : this.draft().rootId;
    return this.roots().find((r) => r.id === id) ?? null;
  });
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => {
    const r = this.root();
    return r ? selectableUnder(r).map((f) => ({ value: f.node.id, label: f.path })) : [];
  });
  /** Plan §5: only the people the root's rules allow (minimum age, eligible social statuses); the others are named with
   * the reason. The server checks the same rules (and its answer is the final word). */
  private readonly eligibility = computed(() => {
    const r = this.root();
    return this.people()
      .filter((p) => p.status === 'Active')
      .map((p) => ({ person: p, reason: r ? ineligibleReason(r, p) : null }));
  });
  protected readonly personOptions = computed<readonly FieldOption[]>(() =>
    this.eligibility().filter((e) => !e.reason).map((e) => ({ value: e.person.id, label: `${e.person.fullNameAr} (${e.person.relationAr})` })),
  );
  protected readonly excludedPeople = computed(() => this.eligibility().filter((e) => !!e.reason));
  protected readonly excludedText = computed(() => this.excludedPeople().map((e) => `${e.person.fullNameAr} — ${e.reason}`).join('، '));
  protected readonly documentTypeOptions = computed<readonly FieldOption[]>(() => ((this.documentTypes.hasValue() ? this.documentTypes.value() : undefined) ?? []).map((t) => ({ value: t.id, label: t.nameAr })));
  protected readonly docLineOptions = computed<readonly FieldOption[]>(() => {
    const m = this.mode();
    return m?.kind === 'document' ? m.need.lines.map((l) => ({ value: l.id, label: l.categoryPathAr })) : [];
  });
  protected readonly lineTotal = computed(() => {
    const d = this.draft();
    const total = (d.quantity ?? 0) * (d.unitCost ?? 0);
    return money(total);
  });

  protected patch<K extends keyof LineDraft>(key: K, value: LineDraft[K]): void {
    this.draft.set({ ...this.draft(), [key]: value });
  }

  protected setRoot(id: string): void {
    this.draft.set({ ...this.draft(), rootId: id, categoryId: '', beneficiaryId: '' });
    const r = this.roots().find((x) => x.id === id);
    const only = r ? selectableUnder(r) : [];
    if (only.length === 1) this.setCategory(only[0].node.id);
  }

  /** The item's default unit and unit cost prefill (never overwrite what the user typed). */
  protected setCategory(id: string): void {
    const r = this.root();
    const node = r ? selectableUnder(r).find((f) => f.node.id === id)?.node : undefined;
    const d = this.draft();
    this.draft.set({
      ...d,
      categoryId: id,
      unit: d.unit || node?.defaultUnit || '',
      unitCost: d.unitCost ?? node?.defaultUnitCost ?? null,
    });
  }

  private reset(m: NeedDrawerMode | null): void {
    this.error.set(null);
    this.busy.set(false);
    this.note.set('');
    this.markPerson.set(false);
    this.markFamily.set(false);
    this.file.set(null);
    this.documentTypeId.set('');
    this.docLineId.set('');
    this.docTitle.set('');
    this.docDate.set('');
    if (m?.kind === 'edit') {
      const l = m.line;
      this.draft.set({
        rootId: m.need.rootId, beneficiaryId: m.need.beneficiaryId ?? '', categoryId: l.categoryId, description: l.description ?? '',
        quantity: l.quantity, unit: l.unit ?? '', unitCost: l.unitCost, frequency: l.frequency, startDate: l.startDate ?? '',
        neededBy: l.neededBy ?? '', providerOrPlace: l.providerOrPlace ?? '', priority: l.priority, status: 'Open', notes: l.notes ?? '',
      });
    } else if (m?.kind === 'add' && m.rootId) {
      this.draft.set({ ...EMPTY_LINE, rootId: m.rootId, beneficiaryId: m.beneficiaryId ?? '' });
    } else {
      this.draft.set(EMPTY_LINE);
    }
    this.status.set(m?.kind === 'status' ? m.line.status : 'Open');
    this.initialDraft = JSON.stringify(this.draft());
  }

  private doneText(m: NeedDrawerMode, result: unknown): string {
    if (m.kind === 'document') return 'تم رفع المستند.';
    if (m.kind === 'add' && result && typeof result === 'object' && 'needNumber' in result) {
      const r = result as AddNeedLineResult;
      return r.created ? `أُنشئ الاحتياج ${r.needNumber} وأُضيف البند.` : `أُضيف البند إلى الاحتياج المفتوح ${r.needNumber}.`;
    }
    return 'تم الحفظ.';
  }

  private lineError(): string | null {
    const d = this.draft();
    const m = this.mode();
    const r = this.root();
    if (m?.kind === 'add' && !d.rootId) return 'اختر الاحتياج.';
    if (m?.kind === 'add' && r?.target === 'Beneficiary' && !d.beneficiaryId) return 'اختر الفرد.';
    if (!d.categoryId) return 'اختر البند.';
    if (d.quantity === null || d.quantity <= 0 || !isMoney(d.quantity)) return 'الكمية رقم موجب بخانتين عشريتين على الأكثر.';
    if (d.unitCost !== null && !isMoney(d.unitCost)) return 'تكلفة الوحدة رقم غير سالب بخانتين عشريتين على الأكثر.';
    return null;
  }

  protected async save(): Promise<void> {
    const m = this.mode();
    if (!m) return;
    const d = this.draft();
    const blank = (s: string): string | null => s.trim() || null;
    let action: () => Promise<unknown>;
    switch (m.kind) {
      case 'add':
      case 'edit': {
        const e = this.lineError();
        if (e) {
          this.error.set(e);
          return;
        }
        const common = {
          categoryId: d.categoryId, description: blank(d.description), quantity: d.quantity, unit: blank(d.unit), unitCost: d.unitCost,
          frequency: d.frequency, startDate: blank(d.startDate), neededBy: blank(d.neededBy), providerOrPlace: blank(d.providerOrPlace),
          priority: d.priority, notes: blank(d.notes),
        };
        action =
          m.kind === 'add'
            ? () => firstValueFrom(this.api.addLine(this.familyId(), { ...common, rootId: d.rootId, beneficiaryId: d.beneficiaryId || null, status: d.status, markBeneficiaryWaiting: d.status === 'Waiting' && !!d.beneficiaryId && this.markPerson(), markFamilyWaiting: d.status === 'Waiting' && this.markFamily() })) // FC-FIX-2 (R-M1): the prototype's add as Waiting, with its prompt
            : () => firstValueFrom(this.api.updateLine(m.line.id, common));
        break;
      }
      case 'status': {
        const note = this.note().trim();
        if ((this.status() === 'Waiting' || this.status() === 'Cancelled') && note.length < 3) {
          this.error.set('اكتب السبب (3 أحرف على الأقل).');
          return;
        }
        const waiting = this.status() === 'Waiting';
        action = () =>
          firstValueFrom(
            this.api.changeLineStatus(m.line.id, {
              status: this.status(), note: note || null, markBeneficiaryWaiting: waiting && this.markPerson(), markFamilyWaiting: waiting && this.markFamily(),
            }),
          );
        break;
      }
      case 'document': {
        const f = this.file();
        if (!f) {
          this.error.set('اختر ملفًا.');
          return;
        }
        if (!this.documentTypeId()) {
          this.error.set('اختر نوع المستند.');
          return;
        }
        const form = new FormData();
        form.append('file', f, f.name);
        form.append('documentTypeId', this.documentTypeId());
        if (this.docLineId()) form.append('needLineId', this.docLineId());
        if (this.docDate()) form.append('documentDate', this.docDate());
        if (this.docTitle().trim()) form.append('title', this.docTitle().trim());
        if (this.note().trim()) form.append('note', this.note().trim());
        action = () => firstValueFrom(this.api.uploadDocument(m.need.id, form));
        break;
      }
    }

    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await action();
      this.toast.show(this.doneText(m, result), 'success');
      this.saved.emit();
    } catch (error: unknown) {
      const message = error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
      this.error.set(message);
      if (m.kind === 'add' || m.kind === 'edit') this.wizard()?.applyServerError({ title: familyErrorCode(error), detail: message });
    } finally {
      this.busy.set(false);
    }
  }
}
