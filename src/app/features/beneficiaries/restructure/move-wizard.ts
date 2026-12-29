import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { FamilyRestructureApiService } from '@data/beneficiaries/family-restructure-api.service';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import type { FamilyReasonKind, MoveResult } from '@data/beneficiaries/models/family-restructure.model';
import { AmsLoading } from '@ui/load-state/load-state';
import { AmsButton } from '@ui/button/button';
import { AmsFormWizard, AmsWizardStep, type WizardErrorTarget, type WizardErrors, type WizardStep } from '@ui/form-wizard/form-wizard';
import { AmsField, type FieldOption } from '@ui/field/field';
import { familyErrorCode, liveUsages } from '../family-errors';
import { FamilyInfoForm } from '../family/family-info-form';
import { useFamilyInfoLookups } from '../family/family-info-lookups';
import {
  dropInactive,
  emptyFamilyInfo,
  familyInfoDiff,
  familyInfoErrors,
  splitPrefill,
  toFamilyRequest,
  type FamilyInfoDraft,
} from '../family/family-info-model';
import { LiveUsageList } from '../members/live-usage-list';
import { checkedOf } from '@util/dom';
import { FamilyTargetPicker } from './family-target-picker';
import { ReasonFields, reasonTextValid } from './reason-fields';
import {
  prefillKeep,
  prefillRelations,
  relationDraftText,
  relationRowComplete,
  toRelationInputs,
  type PrefillMember,
  type RelationDraft,
} from './relation-prefill';
import { RelationsTable, type RelationRowLabel } from './relations-table';

export type MoveTargetKind = 'new' | 'existing';

/** E1: the refusals that concern the new family's own fields — shown in its step, which then opens. */
const NEW_FAMILY_CODES: ReadonlySet<string> = new Set([
  'CaseType.Inactive',
  'Priority.Inactive',
  'IncomeStatus.Inactive',
  'Beneficiary.CaseTypeNotFound',
  'Beneficiary.PriorityNotFound',
  'Beneficiary.IncomeStatusNotFound',
  'Beneficiary.SocialStatusNotFound',
]);

const asPrefill = (m: FamilyMemberDto): PrefillMember => ({
  id: m.id,
  relation: m.relation,
  relationOther: m.relationOther,
  gender: m.gender,
});

/**
 * FAM-W2 (plan §4.4) «فصل / نقل أفراد»: choose the members, the target (a NEW family — a split, its head among the moved
 * members, with its own «بيانات الأسرة الجديدة» step — FAM-W3a E1/D4 — or an EXISTING active family found by the server's search), each
 * moved member's relation to the target's head, and — when the current head moves — this family's new head and every
 * remaining member's relation to them. Then the reason, a summary and the confirm. Everything moving is the API's
 * 409 `Family.HeadMoveNeedsReplacement` / `MemberHasOpenLoan` etc.; the screen only says «استخدم الدمج» when nobody would
 * stay. Typed values survive an error.
 */
@Component({
  selector: 'app-move-wizard',
  imports: [
    AmsLoading,
    AmsButton,
    AmsFormWizard,
    AmsWizardStep,
    AmsField,
    FamilyInfoForm,
    FamilyTargetPicker,
    LiveUsageList,
    ReasonFields,
    RelationsTable,
  ],
  templateUrl: './move-wizard.html',
  styleUrl: '../family-shared.scss',
})
export class MoveWizard {
  private readonly api = inject(FamilyRestructureApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);

  readonly open = model(false);
  readonly family = input.required<BeneficiarySummary>();
  readonly members = input.required<readonly FamilyMemberDto[]>();
  /** «نقل إلى أسرة…» on a member row preselects them. */
  readonly preselect = input<string | null>(null);
  readonly done = output<MoveResult>();

  protected readonly active = computed(() => this.members().filter((m) => m.status === 'Active'));
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly moved = computed(() => this.active().filter((m) => this.selected().has(m.id)));
  protected readonly staying = computed(() =>
    this.active().filter((m) => !this.selected().has(m.id)),
  );
  protected readonly headMoves = computed(() => this.moved().some((m) => m.isHead));
  protected readonly everyone = computed(
    () => this.moved().length > 0 && this.staying().length === 0,
  );

  protected readonly targetKind = signal<MoveTargetKind>('new');
  protected readonly targetOptions: readonly FieldOption[] = [
    { value: 'new', label: 'مستفيد جديد (فصل)' },
    { value: 'existing', label: 'مستفيد قائم' },
  ];
  protected readonly existingTarget = signal<BeneficiarySummary | null>(null);
  protected readonly newHeadId = signal('');

  // ─── E1 + D4: the new family's own fields ────────────────────────────────────────────────────────────
  private readonly lookups = useFamilyInfoLookups();
  protected readonly newInfo = signal<FamilyInfoDraft>(emptyFamilyInfo());
  /** The new head the prefill was built for ('' = not built yet — the pickers may still be loading). */
  private readonly prefilledFor = signal('');
  /** The name the prefill wrote; a later head change renames only if the user kept it. */
  private readonly autoName = signal('');
  protected readonly dropped = signal<readonly string[]>([]);
  protected readonly infoOpen = signal(false);
  protected readonly stepError = signal<string | null>(null);
  protected readonly infoErrors = computed(() => familyInfoErrors(this.newInfo()));
  protected readonly infoReady = computed(() => this.targetKind() === 'new' && !!this.newHeadId() && !!this.prefilledFor());
  /** Collapsed unless something was dropped, no case type is left, a field is invalid, or the server refused one. */
  protected readonly infoExpanded = computed(
    () => this.infoOpen() || this.dropped().length > 0 || Object.keys(this.infoErrors()).length > 0 || !!this.stepError(),
  );
  protected readonly infoSummary = computed(() => {
    const d = this.newInfo();
    return [d.nameAr || '—', `أنواع الحالة: ${d.caseTypeIds.length}`, d.address || null, d.phone || null].filter(Boolean).join(' · ');
  });
  protected readonly infoDiff = computed(() => familyInfoDiff(this.newInfo(), this.family()));
  protected readonly newHeadOptions = computed<readonly FieldOption[]>(() =>
    this.moved().map((m) => ({ value: m.id, label: `${m.fullNameAr} (${m.relationAr})` })),
  );

  protected readonly relations = signal<readonly RelationDraft[]>([]);
  /** E2: a move to an EXISTING family — «مراجعة» stays disabled until every moved member's relation is chosen. */
  protected readonly movedRelationsComplete = computed(
    () => this.relations().length === this.moved().length && this.relations().every(relationRowComplete),
  );
  protected readonly sourceNewHeadId = signal('');
  protected readonly sourceHeadOptions = computed<readonly FieldOption[]>(() =>
    this.staying().map((m) => ({ value: m.id, label: `${m.fullNameAr} (${m.relationAr})` })),
  );
  protected readonly sourceRelations = signal<readonly RelationDraft[]>([]);

  protected readonly reasonKind = signal<FamilyReasonKind>('Marriage');
  protected readonly reasonText = signal('');
  protected readonly tried = signal(false);
  protected readonly reviewing = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly live = computed(() => liveUsages(this.lastError()));
  private readonly lastError = signal<unknown>(null);

  protected readonly labels = computed<Readonly<Record<string, RelationRowLabel>>>(() =>
    Object.fromEntries(
      this.active().map((m) => [
        m.id,
        { name: m.fullNameAr, number: m.beneficiaryNumber, before: m.relationAr, relation: m.relation, relationOther: m.relationOther },
      ]),
    ),
  );
  protected readonly targetHeadName = computed(() => {
    if (this.targetKind() === 'existing') return this.existingTarget()?.head?.fullNameAr ?? '—';
    return this.moved().find((m) => m.id === this.newHeadId())?.fullNameAr ?? '—';
  });

  // ─── RD2 (P12, M6): الأفراد · إلى أين · صلات الأفراد · السبب · المراجعة ─────────────────────────────────────────
  private readonly wizard = viewChild<AmsFormWizard>('wz');
  protected readonly steps = computed<readonly WizardStep[]>(() => [
    { key: 'members', title: 'الأفراد المنقولون' },
    { key: 'target', title: 'إلى أين' },
    { key: 'relations', title: 'صلات الأفراد' },
    { key: 'reason', title: 'السبب' },
    { key: 'review', title: 'المراجعة', review: true },
  ]);
  protected readonly errorMap: Readonly<Record<string, WizardErrorTarget>> = {
    'new-family': { step: 'target', field: '_newFamily' },
    blocked: { step: 'reason', field: '_blocked' },
    'Family.RelationsIncomplete': { step: 'relations' },
    'Family.HeadMoveNeedsReplacement': { step: 'relations' },
    'Family.TargetInactive': { step: 'target' },
    'Family.SameFamily': { step: 'target' },
  };
  protected readonly validate = (key: string): WizardErrors => {
    let errs: Record<string, string> = {};
    if (key === 'members') {
      if (this.moved().length === 0) errs = { _: 'اختر فردًا واحدًا على الأقل.' };
      else if (this.everyone()) errs = { _: 'لا يمكن نقل كل الأفراد — استخدم الدمج في مستفيد آخر.' };
    } else if (key === 'target') {
      if (this.targetKind() === 'existing' && !this.existingTarget()) errs = { _: 'اختر المستفيد المستهدف.' };
      else if (this.targetKind() === 'new' && !this.newHeadId()) errs = { _: 'اختر عائل المستفيد الجديد.' };
      else if (this.targetKind() === 'new' && (!this.infoReady() || Object.keys(this.infoErrors()).length > 0)) errs = { _: 'أكمل بيانات المستفيد الجديد.' };
    } else if (key === 'relations') {
      const expected = this.targetKind() === 'new' ? this.moved().length - 1 : this.moved().length;
      const movedOk = this.relations().length === expected && this.relations().every(relationRowComplete);
      const sourceOk =
        !this.headMoves() ||
        (!!this.sourceNewHeadId() && this.sourceRelations().length === this.staying().length - 1 && this.sourceRelations().every(relationRowComplete));
      if (!movedOk || !sourceOk) errs = { _: 'أكمل صلة كل فرد.' };
    } else if (key === 'reason' && !reasonTextValid(this.reasonText())) {
      errs = { reasonText: 'اكتب السبب.' };
    }
    if (Object.keys(errs).length) this.tried.set(true);
    return errs;
  };

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const pre = this.preselect();
        this.selected.set(new Set(pre && this.active().some((m) => m.id === pre) ? [pre] : []));
        this.targetKind.set('new');
        this.existingTarget.set(null);
        this.newHeadId.set('');
        this.newInfo.set(emptyFamilyInfo());
        this.prefilledFor.set('');
        this.autoName.set('');
        this.dropped.set([]);
        this.infoOpen.set(false);
        this.stepError.set(null);
        this.reasonKind.set('Marriage');
        this.reasonText.set('');
        this.tried.set(false);
        this.reviewing.set(false);
        this.error.set(null);
        this.lastError.set(null);
        this.refill();
      });
    });
    // E1: once the step opens on its own (a dropped value, an invalid field, a refusal) it stays open while it is fixed.
    effect(() => {
      if (this.infoExpanded() && this.infoReady()) untracked(() => this.infoOpen.set(true));
    });
    // E1: the new family's fields are built once a head is chosen AND the pickers are in (to know what is active).
    effect(() => {
      const head = this.newHeadId();
      const rows = this.lookups.rows();
      if (!this.open() || this.targetKind() !== 'new' || !head || !rows) return;
      untracked(() => {
        const name = this.moved().find((m) => m.id === head)?.fullNameAr ?? '';
        if (!this.prefilledFor()) {
          const { draft, dropped } = dropInactive(splitPrefill(this.family(), name), rows);
          this.newInfo.set(draft);
          this.dropped.set(dropped);
          this.autoName.set(name);
          this.prefilledFor.set(head);
        } else if (this.prefilledFor() !== head) {
          if (this.newInfo().nameAr === this.autoName()) this.newInfo.set({ ...this.newInfo(), nameAr: name });
          this.autoName.set(name);
          this.prefilledFor.set(head);
        }
      });
    });
  }

  protected isSelected(id: string): boolean {
    return this.selected().has(id);
  }

  protected readonly checkedOf = checkedOf;

  protected toggle(id: string, on: boolean): void {
    const next = new Set(this.selected());
    if (on) next.add(id);
    else next.delete(id);
    this.selected.set(next);
    if (!this.moved().some((m) => m.id === this.newHeadId()))
      this.newHeadId.set(this.moved()[0]?.id ?? '');
    if (!this.staying().some((m) => m.id === this.sourceNewHeadId())) this.sourceNewHeadId.set('');
    this.refill();
  }

  protected setTargetKind(kind: MoveTargetKind): void {
    this.targetKind.set(kind);
    this.refill();
  }

  protected pickTarget(f: BeneficiarySummary | null): void {
    this.existingTarget.set(f);
    this.reviewing.set(false);
  }

  protected pickNewHead(id: string): void {
    this.newHeadId.set(id);
    this.refill();
  }

  protected pickSourceHead(id: string): void {
    this.sourceNewHeadId.set(id);
    this.refillSource();
  }

  /** Re-prefill the moved members' rows: relative to the split's new head, or (an existing family) each keeps their own. */
  private refill(): void {
    this.reviewing.set(false);
    const moved = this.moved().map(asPrefill);
    if (this.targetKind() === 'new') {
      const head = this.newHeadId();
      this.relations.set(
        head && moved.some((m) => m.id === head) ? prefillRelations(moved, head) : [],
      );
    } else {
      this.relations.set(prefillKeep(moved));
    }
    this.refillSource();
  }

  /** The members who stay, relative to this family's new head (the prefill sees the old head too, then drops them). */
  private refillSource(): void {
    const head = this.sourceNewHeadId();
    if (!this.headMoves() || !head) {
      this.sourceRelations.set([]);
      return;
    }
    const oldHead = this.active().find((m) => m.isHead);
    const pool = [...this.staying(), ...(oldHead ? [oldHead] : [])].map(asPrefill);
    this.sourceRelations.set(
      prefillRelations(pool, head).filter((r) => r.beneficiaryId !== oldHead?.id),
    );
  }

  protected readonly valid = computed(() => {
    if (this.moved().length === 0 || this.everyone()) return false;
    if (!reasonTextValid(this.reasonText())) return false;
    if (this.targetKind() === 'existing' && !this.existingTarget()) return false;
    if (this.targetKind() === 'new' && (!this.infoReady() || Object.keys(this.infoErrors()).length > 0)) return false;
    const expected = this.targetKind() === 'new' ? this.moved().length - 1 : this.moved().length;
    if (this.relations().length !== expected || !this.relations().every(relationRowComplete))
      return false;
    if (this.headMoves()) {
      if (!this.sourceNewHeadId()) return false;
      if (
        this.sourceRelations().length !== this.staying().length - 1 ||
        !this.sourceRelations().every(relationRowComplete)
      )
        return false;
    }
    return true;
  });

  protected review(): void {
    this.tried.set(true);
    this.stepError.set(null);
    if (this.valid()) this.reviewing.set(true);
  }

  protected async confirm(): Promise<void> {
    if (!this.valid()) return;
    const f = this.family();
    this.busy.set(true);
    this.error.set(null);
    this.lastError.set(null);
    try {
      const result = await firstValueFrom(
        this.api.moveMembers(f.id, {
          beneficiaryIds: this.moved().map((m) => m.id),
          target:
            this.targetKind() === 'existing'
              ? { existingFamilyId: this.existingTarget()!.id, newFamily: null }
              : {
                  existingFamilyId: null,
                  newFamily: { ...toFamilyRequest(this.newInfo()), headMemberId: this.newHeadId() },
                },
          relations: toRelationInputs(this.relations()),
          sourceNewHeadId: this.headMoves() ? this.sourceNewHeadId() : null,
          sourceRelations: this.headMoves() ? toRelationInputs(this.sourceRelations()) : null,
          reasonKind: this.reasonKind(),
          reasonText: this.reasonText().trim(),
        }),
      );
      this.open.set(false);
      this.done.emit(result);
    } catch (error: unknown) {
      this.reviewing.set(false);
      const message = error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
      // E1: a refusal of the new family's own fields opens its step and is shown there.
      if (this.targetKind() === 'new' && NEW_FAMILY_CODES.has(familyErrorCode(error) ?? '')) {
        this.stepError.set(message);
        this.wizard()?.applyServerError({ title: 'new-family', detail: message });
        return;
      }
      this.lastError.set(error);
      this.error.set(message);
      const code = familyErrorCode(error);
      this.wizard()?.applyServerError({ title: code && this.errorMap[code] ? code : 'blocked', detail: message });
    } finally {
      this.busy.set(false);
    }
  }

  protected readonly relationText = relationDraftText;

  protected nameOf(id: string): string {
    return this.active().find((m) => m.id === id)?.fullNameAr ?? '—';
  }
}
