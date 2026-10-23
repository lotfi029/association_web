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
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { FamilyRestructureApiService } from '@data/beneficiaries/family-restructure-api.service';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import {
  RELATION_LABELS,
  type FamilyMemberDto,
} from '@data/beneficiaries/models/family-member.model';
import type {
  FamilyReasonKind,
  MoveResult,
  RelationInput,
} from '@data/beneficiaries/models/family-restructure.model';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, type FieldOption } from '@ui/field/field';
import { liveUsages } from '../family-errors';
import { LiveUsageList } from '../members/live-usage-list';
import { FamilyTargetPicker } from './family-target-picker';
import { ReasonFields, reasonTextValid } from './reason-fields';
import {
  prefillKeep,
  prefillRelations,
  relationRowComplete,
  type PrefillMember,
} from './relation-prefill';
import { RelationsTable, type RelationRowLabel } from './relations-table';

export type MoveTargetKind = 'new' | 'existing';

const asPrefill = (m: FamilyMemberDto): PrefillMember => ({
  id: m.id,
  relation: m.relation,
  relationOther: m.relationOther,
  gender: m.gender,
});

/**
 * FAM-W2 (plan §4.4) «فصل / نقل أفراد»: choose the members, the target (a NEW family — a split, its head among the moved
 * members, its general fields copied from this family — or an EXISTING active family found by the server's search), each
 * moved member's relation to the target's head, and — when the current head moves — this family's new head and every
 * remaining member's relation to them. Then the reason, a summary and the confirm. Everything moving is the API's
 * 409 `Family.HeadMoveNeedsReplacement` / `MemberHasOpenLoan` etc.; the screen only says «استخدم الدمج» when nobody would
 * stay. Typed values survive an error.
 */
@Component({
  selector: 'app-move-wizard',
  imports: [
    AmsButton,
    AmsDrawer,
    AmsField,
    FamilyTargetPicker,
    LiveUsageList,
    ReasonFields,
    RelationsTable,
  ],
  templateUrl: './move-wizard.html',
  styleUrl: '../family-shared.scss',
  host: { style: '--drawer-w: 860px' },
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
    { value: 'new', label: 'أسرة جديدة (فصل)' },
    { value: 'existing', label: 'أسرة قائمة' },
  ];
  protected readonly existingTarget = signal<BeneficiarySummary | null>(null);
  protected readonly newName = signal('');
  protected readonly newHeadId = signal('');
  protected readonly newHeadOptions = computed<readonly FieldOption[]>(() =>
    this.moved().map((m) => ({ value: m.id, label: `${m.fullNameAr} (${m.relationAr})` })),
  );

  protected readonly relations = signal<readonly RelationInput[]>([]);
  protected readonly sourceNewHeadId = signal('');
  protected readonly sourceHeadOptions = computed<readonly FieldOption[]>(() =>
    this.staying().map((m) => ({ value: m.id, label: `${m.fullNameAr} (${m.relationAr})` })),
  );
  protected readonly sourceRelations = signal<readonly RelationInput[]>([]);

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
        { name: m.fullNameAr, number: m.memberNumber, before: m.relationAr },
      ]),
    ),
  );
  protected readonly targetHeadName = computed(() => {
    if (this.targetKind() === 'existing') return this.existingTarget()?.head?.fullNameAr ?? '—';
    return this.moved().find((m) => m.id === this.newHeadId())?.fullNameAr ?? '—';
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const pre = this.preselect();
        this.selected.set(new Set(pre && this.active().some((m) => m.id === pre) ? [pre] : []));
        this.targetKind.set('new');
        this.existingTarget.set(null);
        this.newName.set('');
        this.newHeadId.set('');
        this.reasonKind.set('Marriage');
        this.reasonText.set('');
        this.tried.set(false);
        this.reviewing.set(false);
        this.error.set(null);
        this.lastError.set(null);
        this.refill();
      });
    });
  }

  protected isSelected(id: string): boolean {
    return this.selected().has(id);
  }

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
    const name = this.moved().find((m) => m.id === id)?.fullNameAr;
    if (name && !this.newName().trim()) this.newName.set(name);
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
      prefillRelations(pool, head).filter((r) => r.memberId !== oldHead?.id),
    );
  }

  protected readonly valid = computed(() => {
    if (this.moved().length === 0 || this.everyone()) return false;
    if (!reasonTextValid(this.reasonText())) return false;
    if (this.targetKind() === 'existing' && !this.existingTarget()) return false;
    if (this.targetKind() === 'new' && (!this.newHeadId() || !this.newName().trim())) return false;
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
    if (this.valid()) this.reviewing.set(true);
  }

  protected async confirm(): Promise<void> {
    if (!this.valid()) return;
    const f = this.family();
    this.busy.set(true);
    this.error.set(null);
    this.lastError.set(null);
    const clean = (rows: readonly RelationInput[]) =>
      rows.map((r) => ({
        ...r,
        relationOther: r.relation === 'Other' ? (r.relationOther?.trim() ?? null) : null,
      }));
    try {
      const result = await firstValueFrom(
        this.api.moveMembers(f.id, {
          memberIds: this.moved().map((m) => m.id),
          target:
            this.targetKind() === 'existing'
              ? { existingFamilyId: this.existingTarget()!.id, newFamily: null }
              : {
                  existingFamilyId: null,
                  newFamily: {
                    fullNameAr: this.newName().trim(),
                    phone: f.phone,
                    socialStatusId: f.socialStatusId,
                    declaredHouseholdSize: null,
                    address: f.address,
                    notes: null,
                    caseTypeIds: f.caseTypes.map((c) => c.id),
                    priorityId: f.priority?.id ?? null,
                    incomeStatusId: f.incomeStatus?.id ?? null,
                    monthlyIncome: f.monthlyIncome,
                    incomeSources: f.incomeSources,
                    headMemberId: this.newHeadId(),
                  },
                },
          relations: clean(this.relations()),
          sourceNewHeadId: this.headMoves() ? this.sourceNewHeadId() : null,
          sourceRelations: this.headMoves() ? clean(this.sourceRelations()) : null,
          reasonKind: this.reasonKind(),
          reasonText: this.reasonText().trim(),
        }),
      );
      this.open.set(false);
      this.done.emit(result);
    } catch (error: unknown) {
      this.reviewing.set(false);
      this.lastError.set(error);
      this.error.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
      );
    } finally {
      this.busy.set(false);
    }
  }

  protected relationText(r: RelationInput): string {
    return r.relation === 'Other' ? (r.relationOther ?? 'أخرى') : RELATION_LABELS[r.relation];
  }

  protected nameOf(id: string): string {
    return this.active().find((m) => m.id === id)?.fullNameAr ?? '—';
  }
}
