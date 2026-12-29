import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { IdentitySettingsApiService, type PasswordPolicyUpdate } from '@data/identity/identity-settings-api.service';
import { checkedOf } from '@util/dom';
import { draftOver } from '@util/draft-over';
import { safeRxResource } from '@util/safe-resource';
import { AmsCard } from '@ui/card/card';
import { AmsField } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsSettingsCard } from '@ui/settings-card/settings-card';

/** The API's own bounds (`UpdatePasswordPolicyValidator`), checked here first so a bad value never leaves the form. */
export const POLICY_LIMITS = { minLength: [6, 128], maxAgeDays: [0, 3650], historyCount: [0, 24] } as const;

type NumberKey = keyof typeof POLICY_LIMITS;
type FlagKey = 'requireUppercase' | 'requireLowercase' | 'requireDigit' | 'requireSymbol';

/** FIX-I4: the client check — an out-of-range number or a minimum shorter than the required character kinds. */
export function policyProblem(p: PasswordPolicyUpdate): string | null {
  for (const key of Object.keys(POLICY_LIMITS) as NumberKey[]) {
    const [low, high] = POLICY_LIMITS[key];
    const v = p[key];
    if (!Number.isInteger(v) || v < low || v > high) return `${LABELS[key]}: من ${low} إلى ${high}.`;
  }
  const kinds = [p.requireUppercase, p.requireLowercase, p.requireDigit, p.requireSymbol].filter(Boolean).length;
  return kinds > p.minLength ? 'أقل عدد حروف لا يكفي لأنواع الأحرف المطلوبة.' : null;
}

const LABELS: Readonly<Record<NumberKey, string>> = {
  minLength: 'أقل عدد حروف',
  maxAgeDays: 'مدة الصلاحية بالأيام',
  historyCount: 'كلمات سابقة لا تتكرر',
};
const NUMBERS: readonly { readonly key: NumberKey; readonly hint: string }[] = [
  { key: 'minLength', hint: '' },
  { key: 'maxAgeDays', hint: 'صفر يعني أنها لا تنتهي.' },
  { key: 'historyCount', hint: 'صفر يعني بلا فحص.' },
];
const FLAGS: readonly { readonly key: FlagKey; readonly label: string }[] = [
  { key: 'requireUppercase', label: 'حرف إنجليزي كبير' },
  { key: 'requireLowercase', label: 'حرف إنجليزي صغير' },
  { key: 'requireDigit', label: 'رقم' },
  { key: 'requireSymbol', label: 'رمز' },
];

/**
 * FIX-I4 — «كلمة المرور» (`/settings?s=password-policy`, `Settings.View`; editing `Settings.Update`): the seven
 * `Security.Password*` settings that change / reset / grant enforce, through `GET|PUT /api/settings/password-policy`. A
 * save applies to the next password set; existing passwords are not re-checked.
 */
@Component({
  selector: 'app-password-policy-page',
  imports: [AmsCard, AmsField, AmsLeaveConfirm, AmsLoadError, AmsLoading, AmsPageFrame, AmsSettingsCard],
  templateUrl: './password-policy-page.html',
  styleUrl: './password-policy-page.scss',
})
export class PasswordPolicyPage implements AsksBeforeLeaving {
  private readonly api = inject(IdentitySettingsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);

  protected readonly canUpdate = computed(() => this.permissions.has(SettingsPermissions.Update));
  protected readonly policy = safeRxResource({ stream: () => this.api.passwordPolicy() });
  private readonly edit = draftOver<PasswordPolicyUpdate>(() => {
    const p = this.policy.value();
    if (!p) return null;
    return {
      minLength: p.minLength,
      requireUppercase: p.requireUppercase,
      requireLowercase: p.requireLowercase,
      requireDigit: p.requireDigit,
      requireSymbol: p.requireSymbol,
      maxAgeDays: p.maxAgeDays,
      historyCount: p.historyCount,
    };
  });
  protected readonly form = this.edit.form;
  protected readonly changed = this.edit.changed;
  protected readonly saving = signal(false);
  protected readonly problem = signal('');
  protected readonly labels = LABELS;
  protected readonly numbers = NUMBERS;
  protected readonly flags = FLAGS;
  protected readonly checkedOf = checkedOf;

  private readonly leave = viewChild.required(AmsLeaveConfirm);

  protected readonly modified = computed(() => {
    const p = this.policy.value();
    if (!p?.modifiedAt) return null;
    return `آخر تعديل ${formatInstantCairo(p.modifiedAt)}${p.modifiedByNameAr ? ` بواسطة ${p.modifiedByNameAr}` : ''}`;
  });

  /** An emptied number is `NaN` in the draft, which `policyProblem` refuses, and an empty box on screen. */
  protected numberOf(key: NumberKey): number | null {
    const n = this.form()?.[key] ?? Number.NaN;
    return Number.isNaN(n) ? null : n;
  }

  protected set(key: NumberKey | FlagKey, value: number | boolean | null): void {
    this.edit.set(key, value ?? Number.NaN);
    this.problem.set('');
  }

  /** The route's `leaveGuard` asks here. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.saving(), changed: this.changed() });
  }

  protected async save(): Promise<void> {
    const body = this.form();
    if (!body) return;
    this.problem.set(policyProblem(body) ?? '');
    if (this.problem()) return;
    this.saving.set(true);
    try {
      await firstValueFrom(this.api.savePasswordPolicy(body));
      this.policy.update((p) => p && { ...p, ...body });
      this.edit.clear();
      this.policy.reload(); // «آخر تعديل»
    } catch (err) {
      this.problem.set(this.errorDisplay.refusalFor(err as HttpErrorResponse));
    } finally {
      this.saving.set(false);
    }
  }
}
