import { HttpErrorResponse } from '@angular/common/http';
import { TERMS } from '@core/terms/terms';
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
import { ToastBus } from '@util/toast-bus';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { FamilyRestructureApiService } from '@data/beneficiaries/family-restructure-api.service';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import type {
  FamilyMemberDto,
  LiveMemberUsage,
} from '@data/beneficiaries/models/family-member.model';
import {
  OLD_HEAD_STATUS_LABELS,
  type FamilyReasonKind,
  type OldHeadStatus,
} from '@data/beneficiaries/models/family-restructure.model';
import { RELATION_LABELS } from '@data/beneficiaries/models/family-member.model';
import { todayCairo } from '@util/date';
import { AmsFormWizard, AmsWizardStep, type WizardErrorTarget, type WizardErrors, type WizardStep } from '@ui/form-wizard/form-wizard';
import { AmsField, type FieldOption } from '@ui/field/field';
import { familyErrorCode, liveUsages } from '../family-errors';
import { LiveUsageList } from '../members/live-usage-list';
import { checkedOf } from '@util/dom';
import { ReasonFields, reasonTextValid } from './reason-fields';
import { prefillRelations, relationDraftText, relationRowComplete, toRelationInputs, type RelationDraft } from './relation-prefill';
import { RelationsTable, type RelationRowLabel } from './relations-table';

/** A new head under this age gets a confirmation (the API allows it; the screen only asks). */
export const ADULT_AGE = 18;

/**
 * FAM-W2 (plan §4.3) «تغيير العائل» — ONE dialog: the new head (an active member), what happens to the old head (stays
 * a member / deceased / left, with a date), the reason, every other active member's relation to the NEW head (prefilled,
 * confirmed — a partial list is the API's 400 `Family.RelationsIncomplete`), «تحديث اسم الأسرة» (on by default), then a
 * summary and the confirm. Typed values survive an error.
 */
@Component({
  selector: 'app-head-dialog',
  imports: [AmsFormWizard, AmsWizardStep, AmsField, LiveUsageList, ReasonFields, RelationsTable],
  templateUrl: './head-dialog.html',
  styleUrl: '../family-shared.scss',
})
export class HeadDialog {
  protected readonly T = TERMS;
  private readonly wizard = viewChild<AmsFormWizard>('wz');
  /** RD2 (§5b.2, M6): العائل الجديد · السبب · صلات الأفراد · المراجعة. */
  protected readonly steps: readonly WizardStep[] = [
    { key: 'newHead', title: TERMS.newHead },
    { key: 'reason', title: 'السبب' },
    { key: 'relations', title: 'صلات الأفراد' },
    { key: 'review', title: 'المراجعة', review: true },
  ];
  /** M7: the blockers land on «السبب» (with the `SPN_` links), a bad relation list on «صلات الأفراد». */
  protected readonly errorMap: Readonly<Record<string, WizardErrorTarget>> = {
    'FamilyMember.HeadMustBeReplaced': { step: 'reason' },
    'FamilyMember.HasLiveSponsorship': { step: 'reason' },
    'reason-blocked': { step: 'reason', field: '_blocked' },
    'Family.RelationsIncomplete': { step: 'relations' },
    'Family.NewHeadInvalid': { step: 'newHead', field: 'newHeadId' },
    'Family.NoActiveHead': { step: 'newHead', field: 'newHeadId' },
  };
  protected readonly validate = (key: string): WizardErrors => {
    let errs: Record<string, string> = {};
    if (key === 'newHead' && !this.newHead()) errs = { newHeadId: 'اختر العائل الجديد.' };
    else if (key === 'reason' && !reasonTextValid(this.reasonText())) errs = { reasonText: 'اكتب السبب.' };
    else if (key === 'relations' && !(this.relations().length === this.active().length - 1 && this.relations().every(relationRowComplete))) {
      errs = { _: 'أكمل صلة كل فرد بالعائل الجديد.' };
    }
    if (Object.keys(errs).length) this.tried.set(true);
    return errs;
  };

  private readonly api = inject(FamilyRestructureApiService);
  private readonly toast = inject(ToastBus);
  private readonly errorDisplay = inject(ErrorDisplayService);

  readonly open = model(false);
  readonly family = input.required<BeneficiarySummary>();
  readonly members = input.required<readonly FamilyMemberDto[]>();
  /** «تعيين ربًّا للأسرة» on a member row preselects them. */
  readonly preselect = input<string | null>(null);
  readonly done = output<void>();

  protected readonly today = todayCairo();
  protected readonly active = computed(() => this.members().filter((m) => m.status === 'Active'));
  protected readonly oldHead = computed(() => this.active().find((m) => m.isHead) ?? null);
  protected readonly candidates = computed(() => this.active().filter((m) => !m.isHead));
  protected readonly candidateOptions = computed<readonly FieldOption[]>(() =>
    this.candidates().map((m) => ({
      value: m.id,
      label: `${m.fullNameAr} (${m.relationAr})${m.ageYears !== null ? ` — ${m.ageYears} سنة` : ''}`,
    })),
  );
  protected readonly outcomeOptions: readonly FieldOption[] = (
    Object.keys(OLD_HEAD_STATUS_LABELS) as OldHeadStatus[]
  ).map((k) => ({
    value: k,
    label: OLD_HEAD_STATUS_LABELS[k],
  }));

  protected readonly newHeadId = signal('');
  protected readonly outcome = signal<OldHeadStatus>('StaysMember');
  protected readonly statusDate = signal('');
  protected readonly reasonKind = signal<FamilyReasonKind>('Death');
  protected readonly reasonText = signal('');
  protected readonly relations = signal<readonly RelationDraft[]>([]);
  protected readonly updateName = signal(true);
  protected readonly checkedOf = checkedOf;
  protected readonly tried = signal(false);
  protected readonly reviewing = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly live = signal<readonly LiveMemberUsage[]>([]);

  protected readonly newHead = computed(
    () => this.candidates().find((m) => m.id === this.newHeadId()) ?? null,
  );
  protected readonly minor = computed(() => {
    const age = this.newHead()?.ageYears;
    return age !== null && age !== undefined && age < ADULT_AGE;
  });
  protected readonly labels = computed<Readonly<Record<string, RelationRowLabel>>>(() =>
    Object.fromEntries(
      this.active().map((m) => [
        m.id,
        { name: m.fullNameAr, number: m.beneficiaryNumber, before: m.relationAr },
      ]),
    ),
  );
  protected readonly relationLabels = RELATION_LABELS;
  protected readonly outcomeLabels = OLD_HEAD_STATUS_LABELS;

  constructor() {
    // Reset on every open; a preselected member becomes the new head.
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.outcome.set('StaysMember');
        this.statusDate.set(this.today);
        this.reasonKind.set('Death');
        this.reasonText.set('');
        this.updateName.set(true);
        this.tried.set(false);
        this.reviewing.set(false);
        this.error.set(null);
        this.live.set([]);
        this.pickNewHead(
          this.preselect() && this.candidates().some((m) => m.id === this.preselect())
            ? this.preselect()!
            : '',
        );
      });
    });
  }

  /** Choosing the new head re-prefills every row (the user confirms each). */
  protected pickNewHead(id: string): void {
    this.newHeadId.set(id);
    this.reviewing.set(false);
    this.relations.set(
      id
        ? prefillRelations(
            this.active().map((m) => ({
              id: m.id,
              relation: m.relation,
              relationOther: m.relationOther,
              gender: m.gender,
            })),
            id,
          )
        : [],
    );
  }

  protected readonly valid = computed(
    () =>
      !!this.newHead() &&
      reasonTextValid(this.reasonText()) &&
      this.relations().length === this.active().length - 1 &&
      this.relations().every(relationRowComplete),
  );

  protected review(): void {
    this.tried.set(true);
    if (!this.valid()) return;
    this.reviewing.set(true);
  }

  protected async confirm(): Promise<void> {
    if (!this.valid()) return;
    this.busy.set(true);
    this.error.set(null);
    this.live.set([]);
    try {
      const res = await firstValueFrom(
        this.api.changeHead(this.family().id, {
          newHeadMemberId: this.newHeadId(),
          oldHeadStatus: this.outcome(),
          reasonKind: this.reasonKind(),
          reasonText: this.reasonText().trim(),
          relations: toRelationInputs(this.relations()),
          updateFamilyName: this.updateName(),
          statusDate: this.outcome() === 'StaysMember' ? null : this.statusDate() || null,
        }),
      );
      for (const w of res?.warnings ?? []) this.toast.show(w, 'info');
      this.open.set(false);
      this.done.emit();
    } catch (error: unknown) {
      this.reviewing.set(false);
      const message = error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
      this.error.set(message);
      this.live.set(liveUsages(error));
      const code = familyErrorCode(error);
      this.wizard()?.applyServerError({ title: code === 'FamilyMember.HasLiveSponsorship' || code === 'FamilyMember.HeadMustBeReplaced' ? 'reason-blocked' : code, detail: message });
    } finally {
      this.busy.set(false);
    }
  }

  protected readonly relationText = relationDraftText;
}
