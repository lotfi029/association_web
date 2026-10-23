import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions } from '@core/permissions/permissions';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { SponsorshipsApiService } from '@data/finance/sponsorships-api.service';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import type { BeneficiarySummary, BeneficiaryUsage } from '@data/beneficiaries/models/beneficiary.model';
import {
  GENDER_LABELS,
  type FamilyMemberDto,
  type LiveMemberUsage,
  type MemberStatus,
} from '@data/beneficiaries/models/family-member.model';
import { REASON_KIND_LABELS, REASON_TEXT_MAX, REASON_TEXT_MIN, type FamilyReasonKind } from '@data/beneficiaries/models/family-restructure.model';
import { todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { existingMember, familyErrorCode, liveUsages, memberUsages } from '../family-errors';
import { usageText } from '../beneficiary-errors';
import { MemberForm, type NationalIdConflict } from './member-form/member-form';
import { emptyMember, hasMemberErrors, memberDraftOf, toMemberInput, type MemberDraft, type MemberRules } from './member-form/member-form-model';
import { useMemberLookups } from './member-lookups';
import { locateNationalIdConflict } from './nid-conflict';

const STATUS_VARIANT: Readonly<Record<MemberStatus, PillVariant>> = { Active: 'success', Deceased: 'archived', Left: 'neutral' };

/** One live sponsorship number, linked only when the caller may open the sponsorships page (V2/V3). */
interface LiveNumber {
  readonly number: string;
  readonly id: string | null;
}

/**
 * FAM-W1 (plan §7) «أفراد الأسرة»: the members, active first (head, then orphans — the API's order), with the row actions
 * the caller may use: «تعديل» (`Update`), «تسجيل وفاة / ترك الأسرة» and «إعادة لنشط» (`Update`; never on the head;
 * reactivation never on a merged family), «حذف» (`Inventory.Beneficiaries.Delete` — a member entered by mistake, never
 * the head). The health column renders only with `Members.Health`.
 */
@Component({
  selector: 'app-family-members-tab',
  imports: [AmsButton, AmsConfirmDialog, AmsDrawer, AmsEmpty, AmsField, AmsPill, AmsTable, AmsCellTemplateDirective, MemberForm, RouterLink],
  templateUrl: './members-tab.html',
  styleUrl: '../family-shared.scss',
})
export class FamilyMembersTab {
  private readonly api = inject(FamilyMembersApiService);
  private readonly familiesApi = inject(BeneficiariesApiService);
  private readonly sponsorshipsApi = inject(SponsorshipsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly memberLookups = useMemberLookups();

  readonly family = input.required<BeneficiarySummary>();
  /** A member change moves the family's head / counts / badges — the host reloads it. */
  readonly changed = output<void>();

  protected readonly members = httpResource<readonly FamilyMemberDto[]>(() => `/api/beneficiaries/${this.family().id}/members`);
  protected readonly rows = computed(() => this.members.value() ?? []);

  protected readonly merged = computed(() => this.family().mergedInto !== null);
  protected readonly canUpdate = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.Update));
  protected readonly canDelete = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.Delete));
  protected readonly canHealth = this.memberLookups.canHealth;

  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'number', label: 'الرقم' },
    { key: 'name', label: 'الاسم' },
    { key: 'relation', label: 'صلة القرابة' },
    { key: 'gender', label: 'النوع' },
    { key: 'age', label: 'العمر', numeric: true },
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
        return m.memberNumber;
      case 'name':
        return m.fullNameAr;
      case 'relation':
        return m.relationAr;
      case 'gender':
        return m.gender ? GENDER_LABELS[m.gender] : '—';
      case 'age':
        return m.age === null ? '—' : String(m.age);
      case 'education':
        return [m.educationStatus?.nameAr, m.educationDetail].filter(Boolean).join(' — ') || '—';
      case 'work':
        return [m.workStatus?.nameAr, m.occupation].filter(Boolean).join(' — ') || '—';
      case 'health':
        return [m.healthStatus?.nameAr, m.hasDisability ? 'إعاقة' : null].filter(Boolean).join(' — ') || '—';
      case 'orphan':
        return m.isOrphan ? 'يتيم' : '—';
      case 'status':
        return m.statusAr;
      default:
        return '';
    }
  };
  protected readonly statusVariant = (m: FamilyMemberDto): PillVariant => STATUS_VARIANT[m.status] ?? 'neutral';

  constructor() {
    effect(() => {
      this.family();
      this.closeEditor();
      this.closeStatus();
    });
  }

  // ─── add / edit ─────────────────────────────────────────────────────────────────────────────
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
    this.resetEditor();
    this.editorOpen.set(true);
  }

  protected openEdit(m: FamilyMemberDto): void {
    this.editing.set(m);
    this.draft.set(memberDraftOf(m));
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

  protected async saveMember(): Promise<void> {
    this.editorTried.set(true);
    const rules = this.editorRules();
    if (hasMemberErrors(this.draft(), rules)) return;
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
      const message = error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
      const existing = existingMember(error);
      if (existing) {
        const { familyId: otherId } = await locateNationalIdConflict(this.familiesApi, [this.draft().nationalId], existing);
        this.editorConflict.set({
          detail: message,
          familyNumber: existing.familyNumber,
          familyId: otherId,
          canOpen: canOpen('/beneficiaries', (p) => this.permissions.has(p)),
        });
      } else if (familyErrorCode(error) === 'FamilyMember.NationalIdRepeated') {
        this.editorNidError.set(message);
      } else {
        this.editorError.set(message);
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
  protected readonly statusLinks = signal<ReadonlyMap<string, string>>(new Map());
  protected readonly today = todayCairo();
  protected readonly reasonMin = REASON_TEXT_MIN;
  protected readonly reasonMax = REASON_TEXT_MAX;
  protected readonly reasonOptions: readonly FieldOption[] = (Object.keys(REASON_KIND_LABELS) as FamilyReasonKind[]).map((k) => ({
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
    return this.statusTried() && (n < REASON_TEXT_MIN || n > REASON_TEXT_MAX) ? `السبب من ${REASON_TEXT_MIN} إلى ${REASON_TEXT_MAX} حرف.` : null;
  });
  protected readonly canLinkSponsorships = computed(
    () => this.permissions.has(FinancePermissions.Sponsorships.View) && canOpen('/finance/sponsorships', (p) => this.permissions.has(p), 'sponsorships'),
  );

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
    this.statusLinks.set(new Map());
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

  protected liveNumbers(u: LiveMemberUsage): readonly LiveNumber[] {
    return u.numbers.map((n) => ({ number: n, id: this.statusLinks().get(n) ?? null }));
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
      await firstValueFrom(
        this.api.changeStatus(this.family().id, m.id, {
          status: this.statusTarget(),
          date: this.statusDate() || null,
          reason: this.statusReason().trim(),
          reasonKind: this.statusReasonKind(),
        }),
      );
      this.toast.show('تم تسجيل حالة الفرد.', 'success');
      this.statusOpen.set(false);
      this.members.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.statusError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
      const live = liveUsages(error);
      this.statusLive.set(live);
      if (live.length && this.canLinkSponsorships()) void this.resolveSponsorshipLinks(live);
    } finally {
      this.statusBusy.set(false);
    }
  }

  /** V2: the `SPN_` numbers become links only for a holder of `Finance.Sponsorships.View`, resolved through the family's
   * own sponsorship list (a Finance read — never made without the permission). */
  private async resolveSponsorshipLinks(live: readonly LiveMemberUsage[]): Promise<void> {
    try {
      const page = await firstValueFrom(this.sponsorshipsApi.byBeneficiary(this.family().id));
      const wanted = new Set(live.flatMap((u) => u.numbers));
      this.statusLinks.set(new Map(page.filter((s) => wanted.has(s.number)).map((s) => [s.number, s.id])));
    } catch {
      // Unresolved numbers stay plain text.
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
      this.deleteError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.deleting.set(false);
    }
  }
}
