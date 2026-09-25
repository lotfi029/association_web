import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import type { CaseTypeSummary, CreateBeneficiaryLookupCommand, SocialStatusSummary } from '@data/beneficiaries/models/beneficiary.model';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';

interface FormModel {
  nameAr: string;
  nameEn: string;
}

const EMPTY_FORM: FormModel = { nameAr: '', nameEn: '' };

/** M2 — `/beneficiaries/lookups` (prototype `vBLookups`): two half-cards, social statuses and case
 * types. Both are Guid-id lookups with `isActive` on the same `PUT` body (no separate
 * activate/deactivate route) — structurally the same shape as M1's Categories/Units page, but its
 * own component here since `features/beneficiaries` may not import `features/inventory`. */
@Component({
  selector: 'app-beneficiary-lookups-page',
  imports: [AmsButton, AmsCard, AmsField, AmsPill],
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
    const command: CreateBeneficiaryLookupCommand = { nameAr: f.nameAr.trim(), nameEn: f.nameEn.trim() || null };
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
      await firstValueFrom(this.api.updateSocialStatus(row.id, { nameAr: row.nameAr, nameEn: row.nameEn, isActive: !row.isActive }));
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
    const command: CreateBeneficiaryLookupCommand = { nameAr: f.nameAr.trim(), nameEn: f.nameEn.trim() || null };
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
      await firstValueFrom(this.api.updateCaseType(row.id, { nameAr: row.nameAr, nameEn: row.nameEn, isActive: !row.isActive }));
      this.caseTypes.reload();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingCaseTypeId.set(null);
    }
  }
}
