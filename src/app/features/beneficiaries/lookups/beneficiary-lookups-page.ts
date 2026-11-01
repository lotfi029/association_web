import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import type {
  CaseTypeSummary,
  CreateBeneficiaryLookupCommand,
  PrioritySummary,
  SocialStatusSummary,
} from '@data/beneficiaries/models/beneficiary.model';
import { ToastBus } from '@util/toast-bus';
import { CaseLookupCard } from './case-lookup-card';
import { FamilyLookupCard } from './family-lookup-card';
import { NeedTreeCard } from './need-tree-card';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill, PRIORITY_TONE_OPTIONS, priorityVariant } from '@ui/pill/pill';

interface FormModel {
  nameAr: string;
}

const EMPTY_FORM: FormModel = { nameAr: '' };

interface PriorityFormModel {
  nameAr: string;
  rank: number | null;
  colorToken: string;
}

const EMPTY_PRIORITY: PriorityFormModel = { nameAr: '', rank: null, colorToken: 'warning' };
export const PRIORITY_RANK_MAX = 1000;

/** M2 — `/families/lookups` (prototype `vBLookups`): two half-cards, social statuses and case
 * types; BS-W2 adds a third, «أولويات الأسر» (BS-A2: name, rank 1..1000 unique, a colour token; deactivated, never
 * deleted). Both are Guid-id lookups with `isActive` on the same `PUT` body (no separate
 * activate/deactivate route) — structurally the same shape as M1's Categories/Units page, but its
 * own component here since `features/beneficiaries` may not import `features/inventory`. */
@Component({
  selector: 'app-beneficiary-lookups-page',
  imports: [AmsButton, AmsCard, AmsField, AmsPill, CaseLookupCard, FamilyLookupCard, NeedTreeCard],
  templateUrl: './beneficiary-lookups-page.html',
  styleUrl: './beneficiary-lookups-page.scss',
})
export class BeneficiaryLookupsPage {
  private readonly api = inject(BeneficiaryLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly SettingsPermissions = SettingsPermissions;

  protected readonly socialStatuses = httpResource<readonly SocialStatusSummary[]>(() => '/api/social-statuses?includeInactive=true');
  protected readonly caseTypes = httpResource<readonly CaseTypeSummary[]>(() => '/api/case-types?includeInactive=true');
  protected readonly socialStatusItems = computed(() => this.socialStatuses.value() ?? []);
  protected readonly caseTypeItems = computed(() => this.caseTypes.value() ?? []);

  // ─── social statuses ──────────────────────────────────────────────────────────────────────
  protected readonly showSocialStatusForm = signal(false);
  protected readonly socialStatusForm = signal<FormModel>(EMPTY_FORM);
  protected readonly savingSocialStatus = signal(false);
  protected readonly socialStatusError = signal<string | null>(null);
  protected readonly togglingSocialStatusId = signal<string | null>(null);

  protected updateSocialStatusField<K extends keyof FormModel>(key: K, value: FormModel[K]): void {
    this.socialStatusForm.set({ ...this.socialStatusForm(), [key]: value });
  }

  protected async submitSocialStatus(): Promise<void> {
    const f = this.socialStatusForm();
    if (!f.nameAr.trim()) {
      this.socialStatusError.set('الاسم بالعربية مطلوب.');
      return;
    }
    const command: CreateBeneficiaryLookupCommand = { nameAr: f.nameAr.trim() };
    this.savingSocialStatus.set(true);
    this.socialStatusError.set(null);
    try {
      await firstValueFrom(this.api.createSocialStatus(command));
      this.toast.show('تمت الإضافة.', 'success');
      this.showSocialStatusForm.set(false);
      this.socialStatusForm.set(EMPTY_FORM);
      this.socialStatuses.reload();
    } catch (error: unknown) {
      this.socialStatusError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingSocialStatus.set(false);
    }
  }

  protected async toggleSocialStatusActive(row: SocialStatusSummary): Promise<void> {
    this.togglingSocialStatusId.set(row.id);
    try {
      await firstValueFrom(this.api.updateSocialStatus(row.id, { nameAr: row.nameAr, isActive: !row.isActive }));
      this.socialStatuses.reload();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingSocialStatusId.set(null);
    }
  }

  // ─── case types ───────────────────────────────────────────────────────────────────────────
  protected readonly showCaseTypeForm = signal(false);
  protected readonly caseTypeForm = signal<FormModel>(EMPTY_FORM);
  protected readonly savingCaseType = signal(false);
  protected readonly caseTypeError = signal<string | null>(null);
  protected readonly togglingCaseTypeId = signal<string | null>(null);

  protected updateCaseTypeField<K extends keyof FormModel>(key: K, value: FormModel[K]): void {
    this.caseTypeForm.set({ ...this.caseTypeForm(), [key]: value });
  }

  protected async submitCaseType(): Promise<void> {
    const f = this.caseTypeForm();
    if (!f.nameAr.trim()) {
      this.caseTypeError.set('الاسم بالعربية مطلوب.');
      return;
    }
    const command: CreateBeneficiaryLookupCommand = { nameAr: f.nameAr.trim() };
    this.savingCaseType.set(true);
    this.caseTypeError.set(null);
    try {
      await firstValueFrom(this.api.createCaseType(command));
      this.toast.show('تمت الإضافة.', 'success');
      this.showCaseTypeForm.set(false);
      this.caseTypeForm.set(EMPTY_FORM);
      this.caseTypes.reload();
    } catch (error: unknown) {
      this.caseTypeError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingCaseType.set(false);
    }
  }

  protected async toggleCaseTypeActive(row: CaseTypeSummary): Promise<void> {
    this.togglingCaseTypeId.set(row.id);
    try {
      await firstValueFrom(this.api.updateCaseType(row.id, { nameAr: row.nameAr, isActive: !row.isActive }));
      this.caseTypes.reload();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingCaseTypeId.set(null);
    }
  }

  // ─── priorities (BS-A2) ───────────────────────────────────────────────────────────────────
  protected readonly priorities = httpResource<readonly PrioritySummary[]>(() => '/api/beneficiary-priorities?includeInactive=true');
  protected readonly priorityItems = computed(() => [...(this.priorities.value() ?? [])].sort((a, b) => a.rank - b.rank));
  protected readonly priorityVariant = priorityVariant;
  protected readonly toneOptions: readonly FieldOption[] = PRIORITY_TONE_OPTIONS;
  protected readonly toneName = (token: string): string => PRIORITY_TONE_OPTIONS.find((t) => t.value === priorityVariant(token))?.label ?? 'رمادي';
  protected readonly showPriorityForm = signal(false);
  /** The row being edited, or null for a new priority. */
  protected readonly editingPriorityId = signal<string | null>(null);
  protected readonly priorityForm = signal<PriorityFormModel>(EMPTY_PRIORITY);
  protected readonly savingPriority = signal(false);
  protected readonly priorityError = signal<string | null>(null);
  protected readonly togglingPriorityId = signal<string | null>(null);

  protected updatePriorityField<K extends keyof PriorityFormModel>(key: K, value: PriorityFormModel[K]): void {
    this.priorityForm.set({ ...this.priorityForm(), [key]: value });
  }

  protected newPriority(): void {
    const next = Math.min(PRIORITY_RANK_MAX, (this.priorityItems().at(-1)?.rank ?? 0) + 1);
    this.priorityForm.set({ ...EMPTY_PRIORITY, rank: next });
    this.editingPriorityId.set(null);
    this.priorityError.set(null);
    this.showPriorityForm.set(true);
  }

  protected editPriority(row: PrioritySummary): void {
    this.priorityForm.set({ nameAr: row.nameAr, rank: row.rank, colorToken: priorityVariant(row.colorToken) });
    this.editingPriorityId.set(row.id);
    this.priorityError.set(null);
    this.showPriorityForm.set(true);
  }

  protected cancelPriority(): void {
    this.showPriorityForm.set(false);
    this.editingPriorityId.set(null);
  }

  protected async submitPriority(): Promise<void> {
    const f = this.priorityForm();
    const rank = f.rank === null ? NaN : Number(f.rank);
    if (!f.nameAr.trim()) {
      this.priorityError.set('الاسم بالعربية مطلوب.');
      return;
    }
    if (!Number.isInteger(rank) || rank < 1 || rank > PRIORITY_RANK_MAX) {
      this.priorityError.set(`الترتيب رقم صحيح من 1 إلى ${PRIORITY_RANK_MAX}.`);
      return;
    }
    const command = { nameAr: f.nameAr.trim(), rank, colorToken: f.colorToken };
    const id = this.editingPriorityId();
    this.savingPriority.set(true);
    this.priorityError.set(null);
    try {
      if (id) {
        const row = this.priorityItems().find((p) => p.id === id);
        await firstValueFrom(this.api.updatePriority(id, { ...command, isActive: row?.isActive ?? true }));
        this.toast.show('تم الحفظ.', 'success');
      } else {
        await firstValueFrom(this.api.createPriority(command));
        this.toast.show('تمت الإضافة.', 'success');
      }
      this.cancelPriority();
      this.priorities.reload();
    } catch (error: unknown) {
      // 409 `Priority.RankTaken` reads the server's own Arabic text.
      this.priorityError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingPriority.set(false);
    }
  }

  protected async togglePriorityActive(row: PrioritySummary): Promise<void> {
    this.togglingPriorityId.set(row.id);
    try {
      await firstValueFrom(
        this.api.updatePriority(row.id, { nameAr: row.nameAr, rank: row.rank, colorToken: row.colorToken, isActive: !row.isActive }),
      );
      this.priorities.reload();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingPriorityId.set(null);
    }
  }
}
