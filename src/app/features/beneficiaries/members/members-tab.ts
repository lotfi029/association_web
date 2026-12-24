import { HttpErrorResponse } from '@angular/common/http';
import { TERMS } from '@core/terms/terms';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { canOpen } from '@core/nav/ia';
import { drawerParam } from '@core/router/drawer-param';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import type {
  BeneficiarySummary,
  BeneficiaryUsage,
} from '@data/beneficiaries/models/beneficiary.model';
import {
  GENDER_LABELS,
  RELATION_LABELS,
  type FamilyMemberDto,
  type LiveMemberUsage,
  type MemberStatus,
} from '@data/beneficiaries/models/family-member.model';
import {
  REASON_KIND_LABELS,
  REASON_TEXT_MAX,
  REASON_TEXT_MIN,
  type FamilyReasonKind,
  type MoveResult,
} from '@data/beneficiaries/models/family-restructure.model';
import { todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsFormWizard, AmsWizardStep, type WizardErrorTarget, type WizardErrors, type WizardStep } from '@ui/form-wizard/form-wizard';
import { AmsMenuButton, type MenuItem } from '@ui/menu-button/menu-button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { existingMember, familyErrorCode, liveUsages, memberUsages } from '../family-errors';
import { usageText } from '../beneficiary-errors';
import { LiveUsageList } from './live-usage-list';
import { MEMBER_FIELD_PART, MemberForm, type NationalIdConflict } from './member-form/member-form';
import {
  emptyMember,
  memberErrors,
  memberDraftOf,
  toMemberInput,
  type MemberDraft,
  type MemberRules,
} from './member-form/member-form-model';
import { HeadDialog } from '../restructure/head-dialog';
import { MergeWizard } from '../restructure/merge-wizard';
import { MoveWizard } from '../restructure/move-wizard';
import { useMemberLookups } from './member-lookups';
import { locateNationalIdConflict } from './nid-conflict';
import { safeHttpResource } from '@util/safe-resource';

const STATUS_VARIANT: Readonly<Record<MemberStatus, PillVariant>> = {
  Active: 'success',
  Deceased: 'archived',
  Left: 'neutral',
};

/**
 * FAM-W1 (plan §7) «أفراد الأسرة»: the members, active first (head, then orphans — the API's order), with the row actions
 * the caller may use: «تعديل» (`Update`), «تسجيل وفاة / ترك الأسرة» and «إعادة لنشط» (`Update`; never on the head;
 * reactivation never on a merged family), «حذف» (`Inventory.Beneficiaries.Delete` — a member entered by mistake, never
 * the head). The health column renders only with `Members.Health`.
 */
@Component({
  selector: 'app-family-members-tab',
  imports: [
    AmsButton,
    AmsConfirmDialog,
    AmsDialog,
    AmsFormWizard,
    AmsWizardStep,
    AmsMenuButton,
    AmsEmpty,
    AmsField,
    AmsLoadError,
    AmsLoading,
    AmsPill,
    AmsReasonDialog,
    AmsTable,
    AmsCellTemplateDirective,
    HeadDialog,
    LiveUsageList,
    MemberForm,
    MergeWizard,
    MoveWizard,
    RouterLink,
  ],
  templateUrl: './members-tab.html',
  styleUrl: '../family-shared.scss',
})
export class FamilyMembersTab {
  private readonly api = inject(FamilyMembersApiService);
  private readonly familiesApi = inject(BeneficiariesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly memberLookups = useMemberLookups();

  readonly family = input.required<BeneficiarySummary>();
  protected readonly familyId = computed(() => this.family().id);
  /** A member change moves the family's head / counts / badges — the host reloads it. */
  readonly changed = output<void>();

  protected readonly members = safeHttpResource<readonly FamilyMemberDto[]>(
    () => `/api/families/${this.family().id}/beneficiaries`,
  );
  protected readonly rows = computed(() => this.members.value() ?? []);
  /** LR W4: open lending units per member («عهدة»), and the warning in the death / leave dialog (R1). */
  protected readonly lendingCounts = safeHttpResource<Readonly<Record<string, number>>>(() => `/api/families/${this.family().id}/lendings/member-counts`);
  protected lendingCount(memberId: string): number {
    return (this.lendingCounts.hasValue() ? this.lendingCounts.value()[memberId] : 0) ?? 0;
  }

  protected readonly merged = computed(() => this.family().mergedInto !== null);
  protected readonly canUpdate = computed(() =>
    this.permissions.has(BeneficiariesPermissions.Beneficiaries.Update),
  );
  protected readonly canDelete = computed(() =>
    this.permissions.has(BeneficiariesPermissions.Beneficiaries.Delete),
  );
  /** FAM-W2: head change, move / split, merge — `Restructure`, never on a merged (read-only) family. */
  protected readonly canRestructure = computed(
    () =>
      this.permissions.has(BeneficiariesPermissions.Beneficiaries.Restructure) && !this.merged(),
  );
  protected readonly canOpenFamily = computed(() =>
    canOpen('/beneficiaries', (p) => this.permissions.has(p)),
  );
  protected readonly canHealth = this.memberLookups.canHealth;

  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'number', label: 'الرقم' },
    { key: 'name', label: 'الاسم' },
    { key: 'relation', label: 'صلة القرابة' },
    { key: 'age', label: 'العمر · النوع' },
    { key: 'social', label: 'الحالة الاجتماعية' },
    { key: 'identity', label: 'الهوية' },
    { key: 'education', label: 'التعليم' },
    { key: 'work', label: 'العمل' },
    ...(this.canHealth() ? [{ key: 'health', label: 'الصحة' }] : []),
    { key: 'orphan', label: 'يتيم' },
    { key: 'status', label: 'الحالة' },
    { key: 'actions', label: 'إجراءات' },
  ]);
  protected readonly rowId = (m: FamilyMemberDto) => m.id;
  protected readonly cellText = (m: FamilyMemberDto, key: string): string => {
    switch (key) {
      case 'number':
        return m.beneficiaryNumber;
      case 'name':
        return m.fullNameAr;
      case 'relation':
        return m.relationAr;
      case 'gender':
        return m.gender ? GENDER_LABELS[m.gender] : '—';
      case 'age':
        return [m.ageYears === null ? null : `${m.ageYears} سنة`, m.gender ? GENDER_LABELS[m.gender] : null].filter(Boolean).join(' · ') || '—';
      case 'social':
        return m.socialStatus?.nameAr ?? '—';
      case 'identity':
        return m.identityComplete ? `${m.idTypeAr} ${m.nationalId ?? ''}`.trim() : 'ناقصة';
      case 'education':
        return [m.educationStatus?.nameAr, m.educationDetail].filter(Boolean).join(' — ') || '—';
      case 'work':
        return [m.workStatus?.nameAr, m.occupation].filter(Boolean).join(' — ') || '—';
      case 'health':
        return (
          [m.healthStatus?.nameAr, m.hasDisability ? 'إعاقة' : null].filter(Boolean).join(' — ') ||
          '—'
        );
      case 'orphan':
        return m.isOrphan ? 'يتيم' : '—';
      case 'status':
        return m.statusAr;
      default:
        return '';
    }
  };
  protected readonly statusVariant = (m: FamilyMemberDto): PillVariant =>
    STATUS_VARIANT[m.status] ?? 'neutral';

  constructor() {
    // E3: only a DIFFERENT family resets the dialogs — a reload of the same one keeps them and what was typed.
    effect(() => {
      this.familyId();
      this.closeEditor();
      this.closeStatus();
      this.headOpen.set(false);
      this.moveOpen.set(false);
      this.mergeOpen.set(false);
    });
    // BRD: the file's «المزيد» asks for one of the three with `?restructure=`; it opens here and the address is cleaned.
    effect(() => {
      const what = this.asked.id();
      if (!what) return;
      this.asked.close();
      if (!this.canRestructure()) return;
      untracked(() => (what === 'head' ? this.openHead() : what === 'move' ? this.openMove() : what === 'merge' ? this.openMerge() : undefined));
    });
  }
  private readonly asked = drawerParam('restructure');

  // ─── restructure (FAM-W2) ───────────────────────────────────────────────────────────────────
  private readonly router = inject(Router);
  protected readonly headOpen = signal(false);
  protected readonly moveOpen = signal(false);
  protected readonly mergeOpen = signal(false);
  protected readonly preselect = signal<string | null>(null);
  /** After a move: the target family, linked when the caller may open it. */
  protected readonly moved = signal<MoveResult | null>(null);

  protected openHead(member: FamilyMemberDto | null = null): void {
    this.preselect.set(member?.id ?? null);
    this.headOpen.set(true);
  }

  protected openMove(member: FamilyMemberDto | null = null): void {
    this.preselect.set(member?.id ?? null);
    this.moveOpen.set(true);
  }

  protected openMerge(): void {
    this.mergeOpen.set(true);
  }

  protected afterHead(): void {
    this.toast.show('تم تغيير العائل.', 'success');
    this.reloadAll();
  }

  // ─── FC W1 (ERD rule 12): the person's own waiting flag - on with a reason, off with one click ───────────────
  protected readonly waitingFor = signal<FamilyMemberDto | null>(null);
  protected readonly waitingOpen = signal(false);

  protected startWaiting(m: FamilyMemberDto): void {
    this.waitingFor.set(m);
    this.waitingOpen.set(true);
  }

  protected async setWaiting(m: FamilyMemberDto, isWaiting: boolean, reason: string | null): Promise<void> {
    try {
      await firstValueFrom(this.api.setWaiting(this.family().id, m.id, { isWaiting, reason }));
      this.toast.show(isWaiting ? 'أُضيف الفرد إلى قائمة الانتظار.' : 'أُزيل الفرد من قائمة الانتظار.', 'success');
      this.reloadAll();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.waitingOpen.set(false);
    }
  }

  protected afterMove(result: MoveResult): void {
    this.moved.set(result);
    this.toast.show(`تم نقل الأفراد إلى المستفيد ${result.targetFamilyNumber}.`, 'success');
    this.reloadAll();
  }

  protected afterMerge(target: BeneficiarySummary): void {
    this.toast.show(`تم الدمج في المستفيد ${target.familyNumber}.`, 'success');
    this.changed.emit();
    void this.router.navigate(['/beneficiaries', target.id]);
  }

  private reloadAll(): void {
    this.members.reload();
    this.changed.emit();
  }

  protected readonly T = TERMS;

  // ─── RD2 (§5b.2): the row's «⋯» menu (phones) - the same actions as its buttons ─────────────────────────────────
  protected rowMenu(row: FamilyMemberDto): readonly MenuItem[] {
    const items: MenuItem[] = [];
    const add = (id: string, label: string) => items.push({ id, label, path: null, query: null });
    const merged = !!this.merged();
    if (this.canUpdate()) {
      add('edit', 'تعديل');
      if (!row.isHead && row.status === 'Active' && !merged) add('status', 'تسجيل وفاة / ترك الأسرة');
      if (!row.isHead && row.status !== 'Active' && !merged) add('status', 'إعادة لنشط');
    }
    if (this.canUpdate() && row.status === 'Active' && !merged) add(row.isWaiting ? 'unwait' : 'wait', row.isWaiting ? 'إزالة من الانتظار' : 'نقل إلى قائمة الانتظار');
    if (this.canRestructure() && !row.isHead && row.status === 'Active') {
      add('head', TERMS.setHead);
      add('move', 'نقل إلى مستفيد…');
    }
    if (this.canDelete() && !row.isHead && !merged) add('delete', 'حذف');
    return items;
  }

  protected onRowMenu(row: FamilyMemberDto, id: string): void {
    if (id === 'edit') this.openEdit(row);
    else if (id === 'status') this.openStatus(row);
    else if (id === 'wait') this.startWaiting(row);
    else if (id === 'unwait') void this.setWaiting(row, false, null);
    else if (id === 'head') this.openHead(row);
    else if (id === 'move') this.openMove(row);
    else if (id === 'delete') void this.deleteMember(row);
  }

  // ─── add / edit: RD2 (M6) the person wizard ──────────────────────────────────────────────────────────────────────
  private readonly memberWizard = viewChild<AmsFormWizard>('memberWz');
  protected readonly memberSteps: readonly WizardStep[] = [
    { key: 'basic', title: 'البيانات الأساسية' },
    { key: 'identity', title: 'الهوية' },
    { key: 'eduwork', title: 'التعليم والعمل', optional: true },
    { key: 'health', title: 'الصحة', optional: true },
    { key: 'review', title: 'المراجعة', review: true },
  ];
  protected readonly memberErrorMap: Readonly<Record<string, WizardErrorTarget>> = {
    nid: { step: 'identity', field: 'nationalId' },
    'Beneficiary.NationalIdInvalid': { step: 'identity', field: 'nationalId' },
    'Beneficiary.IdNumberRequired': { step: 'identity', field: 'nationalId' },
    'Beneficiary.IdentityFieldsRequired': { step: 'identity' },
    'FamilyMember.RelationHeadNotAllowed': { step: 'basic', field: 'relation' },
    'FamilyMember.EducationStatusNotFound': { step: 'eduwork' },
    'FamilyMember.WorkStatusNotFound': { step: 'eduwork' },
    'FamilyMember.LookupInactive': { step: 'eduwork' },
    'FamilyMember.HealthStatusNotFound': { step: 'health' },
  };
  private editorInitial = '';
  protected readonly editorDirty = computed(() => JSON.stringify(this.draft()) !== this.editorInitial);
  protected readonly relationText = computed(() => (this.editorRules().head ? TERMS.head : RELATION_LABELS[this.draft().relation as keyof typeof RELATION_LABELS] ?? '—'));
  protected readonly validateMember = (key: string): WizardErrors => {
    const errs = Object.fromEntries(
      Object.entries(memberErrors(this.draft(), this.editorRules())).filter(([field]) => MEMBER_FIELD_PART[field as keyof typeof MEMBER_FIELD_PART] === key),
    ) as Record<string, string>;
    if (Object.keys(errs).length) this.editorTried.set(true);
    return errs;
  };

  protected readonly editorOpen = signal(false);
  /** null = add. */
  protected readonly editing = signal<FamilyMemberDto | null>(null);
  protected readonly draft = signal<MemberDraft>(emptyMember());
  protected readonly editorTried = signal(false);
  protected readonly editorBusy = signal(false);
  protected readonly editorError = signal<string | null>(null);
  protected readonly editorNidError = signal<string | null>(null);
  protected readonly editorConflict = signal<NationalIdConflict | null>(null);
  protected readonly editorRules = computed<MemberRules>(() => {
    const m = this.editing();
    return { mode: m ? 'edit' : 'add', head: !!m?.isHead };
  });

  protected openAdd(): void {
    this.editing.set(null);
    this.draft.set(emptyMember());
    this.editorInitial = JSON.stringify(this.draft());
    this.resetEditor();
    this.editorOpen.set(true);
  }

  protected openEdit(m: FamilyMemberDto): void {
    this.editing.set(m);
    this.draft.set(memberDraftOf(m));
    this.editorInitial = JSON.stringify(this.draft());
    this.resetEditor();
    this.editorOpen.set(true);
  }

  private resetEditor(): void {
    this.editorTried.set(false);
    this.editorError.set(null);
    this.editorNidError.set(null);
    this.editorConflict.set(null);
  }

  protected closeEditor(): void {
    this.editorOpen.set(false);
  }

  /** The wizard has checked every step. */
  protected async saveMember(): Promise<void> {
    const rules = this.editorRules();
    const familyId = this.family().id;
    const input = toMemberInput(this.draft(), rules, this.canHealth());
    const m = this.editing();
    this.editorBusy.set(true);
    this.resetEditor();
    this.editorTried.set(true);
    try {
      if (m) await firstValueFrom(this.api.update(familyId, m.id, input));
      else await firstValueFrom(this.api.add(familyId, input));
      this.toast.show(m ? 'تم حفظ بيانات الفرد.' : 'تمت إضافة الفرد.', 'success');
      this.editorOpen.set(false);
      this.members.reload();
      this.changed.emit();
    } catch (error: unknown) {
      const message =
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
      const existing = existingMember(error);
      if (existing) {
        const { familyId: otherId } = await locateNationalIdConflict(
          this.familiesApi,
          [this.draft().nationalId],
          existing,
        );
        this.editorConflict.set({
          detail: message,
          familyNumber: existing.familyNumber,
          familyId: otherId,
          canOpen: canOpen('/beneficiaries', (p) => this.permissions.has(p)),
        });
        this.memberWizard()?.applyServerError({ title: 'nid', detail: message });
      } else if (familyErrorCode(error) === 'FamilyMember.NationalIdRepeated') {
        this.editorNidError.set(message);
        this.memberWizard()?.applyServerError({ title: 'nid', detail: message });
      } else {
        this.editorError.set(message);
        this.memberWizard()?.applyServerError({ title: familyErrorCode(error), detail: message });
      }
    } finally {
      this.editorBusy.set(false);
    }
  }

  // ─── status: death / leaving / back to active ──────────────────────────────────────────────
  protected readonly statusOpen = signal(false);
  protected readonly statusMember = signal<FamilyMemberDto | null>(null);
  protected readonly statusTarget = signal<MemberStatus>('Deceased');
  protected readonly statusDate = signal('');
  protected readonly statusReasonKind = signal<FamilyReasonKind>('Death');
  protected readonly statusReason = signal('');
  protected readonly statusTried = signal(false);
  protected readonly statusBusy = signal(false);
  protected readonly statusError = signal<string | null>(null);
  protected readonly statusLive = signal<readonly LiveMemberUsage[]>([]);
  protected readonly today = todayCairo();
  protected readonly reasonMin = REASON_TEXT_MIN;
  protected readonly reasonMax = REASON_TEXT_MAX;
  protected readonly reasonOptions: readonly FieldOption[] = (
    Object.keys(REASON_KIND_LABELS) as FamilyReasonKind[]
  ).map((k) => ({
    value: k,
    label: REASON_KIND_LABELS[k],
  }));
  protected readonly statusOptions = computed<readonly FieldOption[]>(() =>
    this.statusMember()?.status === 'Active'
      ? [
          { value: 'Deceased', label: 'متوفى' },
          { value: 'Left', label: 'ترك الأسرة' },
        ]
      : [{ value: 'Active', label: 'نشط (إعادة للأسرة)' }],
  );
  protected readonly reasonError = computed(() => {
    const n = this.statusReason().trim().length;
    return this.statusTried() && (n < REASON_TEXT_MIN || n > REASON_TEXT_MAX)
      ? `السبب من ${REASON_TEXT_MIN} إلى ${REASON_TEXT_MAX} حرف.`
      : null;
  });

  protected openStatus(m: FamilyMemberDto): void {
    this.statusMember.set(m);
    const target: MemberStatus = m.status === 'Active' ? 'Deceased' : 'Active';
    this.statusTarget.set(target);
    this.statusReasonKind.set(target === 'Deceased' ? 'Death' : 'Other');
    this.statusDate.set(this.today);
    this.statusReason.set('');
    this.statusTried.set(false);
    this.statusError.set(null);
    this.statusLive.set([]);
    this.statusOpen.set(true);
  }

  protected setStatusTarget(value: MemberStatus): void {
    this.statusTarget.set(value);
    if (value === 'Deceased') this.statusReasonKind.set('Death');
    else if (this.statusReasonKind() === 'Death') this.statusReasonKind.set('Other');
  }

  protected closeStatus(): void {
    this.statusOpen.set(false);
  }

  protected async saveStatus(): Promise<void> {
    const m = this.statusMember();
    if (!m) return;
    this.statusTried.set(true);
    if (this.reasonError()) return;
    this.statusBusy.set(true);
    this.statusError.set(null);
    this.statusLive.set([]);
    try {
      const res = await firstValueFrom(
        this.api.changeStatus(this.family().id, m.id, {
          status: this.statusTarget(),
          date: this.statusDate() || null,
          reason: this.statusReason().trim(),
          reasonKind: this.statusReasonKind(),
        }),
      );
      this.toast.show('تم تسجيل حالة الفرد.', 'success');
      for (const w of res?.warnings ?? []) this.toast.show(w, 'info');
      this.statusOpen.set(false);
      this.members.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.statusError.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
      );
      this.statusLive.set(liveUsages(error));
    } finally {
      this.statusBusy.set(false);
    }
  }

  // ─── delete (a member entered by mistake — BR-007 exception, Admin) ─────────────────────────────
  private readonly deleteDialog = viewChild.required(AmsConfirmDialog);
  protected readonly deleting = signal(false);
  protected readonly deleteTarget = signal<FamilyMemberDto | null>(null);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly deleteUsages = signal<readonly BeneficiaryUsage[]>([]);
  protected readonly usageText = usageText;

  protected async deleteMember(m: FamilyMemberDto): Promise<void> {
    if (!this.canDelete() || m.isHead) return;
    this.deleteTarget.set(m);
    this.deleteError.set(null);
    this.deleteUsages.set([]);
    if (!(await this.deleteDialog().request())) return;
    this.deleting.set(true);
    try {
      await firstValueFrom(this.api.delete(this.family().id, m.id));
      this.deleteDialog().close();
      this.toast.show('تم حذف الفرد.', 'success');
      this.members.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.deleteDialog().close();
      this.deleteUsages.set(memberUsages(error));
      this.deleteError.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
      );
    } finally {
      this.deleting.set(false);
    }
  }
}
