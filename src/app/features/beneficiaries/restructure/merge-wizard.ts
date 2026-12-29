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
import type { FamilyReasonKind, RestructureBlocker } from '@data/beneficiaries/models/family-restructure.model';
import { AmsLoadError } from '@ui/load-state/load-state';
import { AmsButton } from '@ui/button/button';
import { AmsFormWizard, AmsWizardStep, type WizardErrorTarget, type WizardErrors, type WizardStep } from '@ui/form-wizard/form-wizard';
import { familyErrorCode, restructureBlockers } from '../family-errors';
import { BlockerList } from './blocker-list';
import { FamilyTargetPicker } from './family-target-picker';
import { ReasonFields, reasonTextValid } from './reason-fields';
import { prefillKeep, relationDraftText, relationRowComplete, toRelationInputs, type RelationDraft } from './relation-prefill';
import { RelationsTable, type RelationRowLabel } from './relations-table';

/**
 * FAM-W2 (plan §4.5) «دمج في أسرة أخرى»: the blockers first (`GET /restructure-blockers` — an open loan, a pending payee,
 * a draft distribution / return / meal line; «دمج» stays disabled while any exist, each linked where the caller may open
 * it, V3), then the target family (server search), every active member's relation to the target's head (each keeps their
 * own as the starting guess — E2: every row starts unset and is chosen, or set by «نفس الصلة»), the reason, a summary and the confirm. A 409 `blockers[]` (something appeared meanwhile)
 * replaces the list. On success the host opens the target. This family then stays read-only, «مدمجة في …».
 */
@Component({
  selector: 'app-merge-wizard',
  imports: [AmsLoadError, AmsButton, AmsFormWizard, AmsWizardStep, BlockerList, FamilyTargetPicker, ReasonFields, RelationsTable],
  templateUrl: './merge-wizard.html',
  styleUrl: '../family-shared.scss',
})
export class MergeWizard {
  private readonly api = inject(FamilyRestructureApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);

  readonly open = model(false);
  readonly family = input.required<BeneficiarySummary>();
  readonly members = input.required<readonly FamilyMemberDto[]>();
  readonly done = output<BeneficiarySummary>();

  protected readonly active = computed(() => this.members().filter((m) => m.status === 'Active'));
  protected readonly blockers = signal<readonly RestructureBlocker[] | null>(null);
  protected readonly blockersError = signal<string | null>(null);
  protected readonly blocked = computed(() => (this.blockers()?.length ?? 1) > 0);
  protected readonly target = signal<BeneficiarySummary | null>(null);
  protected readonly relations = signal<readonly RelationDraft[]>([]);
  /** E2: «مراجعة» stays disabled until every member's relation is chosen. */
  protected readonly relationsComplete = computed(
    () => this.relations().length === this.active().length && this.relations().every(relationRowComplete),
  );
  protected readonly reasonKind = signal<FamilyReasonKind>('Other');
  protected readonly reasonText = signal('');
  protected readonly tried = signal(false);
  protected readonly reviewing = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly labels = computed<Readonly<Record<string, RelationRowLabel>>>(() =>
    Object.fromEntries(
      this.active().map((m) => [
        m.id,
        { name: m.fullNameAr, number: m.beneficiaryNumber, before: m.relationAr, relation: m.relation, relationOther: m.relationOther },
      ]),
    ),
  );

  // ─── RD2 (P12, M6): ما يمنع الدمج · المستفيد المستهدف · صلات الأفراد · السبب · المراجعة ───────────────────────────
  private readonly wizard = viewChild<AmsFormWizard>('wz');
  protected readonly steps: readonly WizardStep[] = [
    { key: 'blockers', title: 'ما يمنع الدمج' },
    { key: 'target', title: 'المستفيد المستهدف' },
    { key: 'relations', title: 'صلات الأفراد' },
    { key: 'reason', title: 'السبب' },
    { key: 'review', title: 'المراجعة', review: true },
  ];
  protected readonly errorMap: Readonly<Record<string, WizardErrorTarget>> = {
    'Family.MergeOpenLoan': { step: 'blockers', field: '_server' },
    'Family.MergePendingDocuments': { step: 'blockers', field: '_server' },
    'Family.TargetInactive': { step: 'target' },
    'Family.SameFamily': { step: 'target' },
    'Family.AlreadyMerged': { step: 'target' },
    'Family.RelationsIncomplete': { step: 'relations' },
  };
  protected readonly validate = (key: string): WizardErrors => {
    let errs: Record<string, string> = {};
    if (key === 'blockers' && this.blocked()) errs = { _: 'لا يمكن الدمج قبل إنهاء ما يمنعه.' };
    else if (key === 'target' && !this.target()) errs = { _: 'اختر المستفيد المستهدف.' };
    else if (key === 'relations' && !this.relationsComplete()) errs = { _: 'اختر صلة القرابة لكل فرد.' };
    else if (key === 'reason' && !reasonTextValid(this.reasonText())) errs = { reasonText: 'اكتب السبب.' };
    if (Object.keys(errs).length) this.tried.set(true);
    return errs;
  };

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.target.set(null);
        this.relations.set(
          prefillKeep(
            this.active().map((m) => ({
              id: m.id,
              relation: m.relation,
              relationOther: m.relationOther,
              gender: m.gender,
            })),
          ),
        );
        this.reasonKind.set('Other');
        this.reasonText.set('');
        this.tried.set(false);
        this.reviewing.set(false);
        this.error.set(null);
        void this.loadBlockers();
      });
    });
  }

  protected async loadBlockers(): Promise<void> {
    this.blockers.set(null);
    this.blockersError.set(null);
    try {
      this.blockers.set(await firstValueFrom(this.api.blockers(this.family().id)));
    } catch (error: unknown) {
      this.blockersError.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
      );
    }
  }

  protected pickTarget(f: BeneficiarySummary | null): void {
    this.target.set(f);
    this.reviewing.set(false);
  }

  protected readonly valid = computed(
    () =>
      !this.blocked() &&
      !!this.target() &&
      reasonTextValid(this.reasonText()) &&
      this.relationsComplete(),
  );

  protected review(): void {
    this.tried.set(true);
    if (this.valid()) this.reviewing.set(true);
  }

  protected async confirm(): Promise<void> {
    const target = this.target();
    if (!this.valid() || !target) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(
        this.api.merge(this.family().id, {
          intoFamilyId: target.id,
          relations: toRelationInputs(this.relations()),
          reasonKind: this.reasonKind(),
          reasonText: this.reasonText().trim(),
        }),
      );
      this.open.set(false);
      this.done.emit(target);
    } catch (error: unknown) {
      this.reviewing.set(false);
      this.error.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
      );
      const fresh = restructureBlockers(error);
      if (fresh.length) this.blockers.set(fresh);
      const code = familyErrorCode(error);
      this.wizard()?.applyServerError({ title: code && this.errorMap[code] ? code : 'Family.MergePendingDocuments', detail: this.error() });
    } finally {
      this.busy.set(false);
    }
  }

  protected readonly relationText = relationDraftText;
}
