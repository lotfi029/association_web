import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import {
  IdentitySettingsApiService,
  type PasswordPolicy,
  type PasswordPolicyUpdate,
} from '@data/identity/identity-settings-api.service';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField } from '@ui/field/field';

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
  return kinds > p.minLength ? 'أقل طول لكلمة المرور لا يكفي لأنواع الأحرف المطلوبة.' : null;
}

const LABELS: Readonly<Record<NumberKey, string>> = {
  minLength: 'أقل طول (حروف)',
  maxAgeDays: 'مدة الصلاحية (أيام، 0 = لا تنتهي)',
  historyCount: 'كلمات المرور السابقة الممنوع تكرارها (0 = بلا فحص)',
};

/**
 * FIX-I4 — «سياسة كلمة المرور» (Settings, `Settings.View`; editing `Settings.Update`): the seven `Security.Password*`
 * settings that change / reset / grant enforce, through `GET|PUT /api/settings/password-policy`. A save applies to the next
 * password set; existing passwords are not re-checked.
 */
@Component({
  selector: 'app-password-policy-page',
  imports: [AmsButton, AmsCard, AmsField],
  templateUrl: './password-policy-page.html',
  styleUrl: './password-policy-page.scss',
})
export class PasswordPolicyPage {
  private readonly api = inject(IdentitySettingsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  protected readonly canUpdate = computed(() => this.permissions.has(SettingsPermissions.Update));
  protected readonly policy = safeRxResource({ stream: () => this.api.passwordPolicy() });
  protected readonly form = signal<PasswordPolicyUpdate | null>(null);
  protected readonly saving = signal(false);
  protected readonly problem = signal<string | null>(null);
  protected readonly labels = LABELS;
  protected readonly numberKeys: readonly NumberKey[] = ['minLength', 'maxAgeDays', 'historyCount'];
  protected readonly flags: readonly { readonly key: FlagKey; readonly label: string }[] = [
    { key: 'requireUppercase', label: 'حرف إنجليزي كبير' },
    { key: 'requireLowercase', label: 'حرف إنجليزي صغير' },
    { key: 'requireDigit', label: 'رقم' },
    { key: 'requireSymbol', label: 'رمز' },
  ];
  private loadedFor: PasswordPolicy | undefined;

  protected readonly modified = computed(() => {
    const p = this.policy.value();
    if (!p?.modifiedAt) return null;
    return `آخر تعديل ${formatInstantCairo(p.modifiedAt)}${p.modifiedByNameAr ? ` بواسطة ${p.modifiedByNameAr}` : ''}`;
  });

  constructor() {
    effect(() => {
      const p = this.policy.value();
      if (!p || p === this.loadedFor) return;
      this.loadedFor = p;
      this.form.set({
        minLength: p.minLength,
        requireUppercase: p.requireUppercase,
        requireLowercase: p.requireLowercase,
        requireDigit: p.requireDigit,
        requireSymbol: p.requireSymbol,
        maxAgeDays: p.maxAgeDays,
        historyCount: p.historyCount,
      });
    });
  }

  protected numberOf(key: NumberKey): string {
    const f = this.form();
    return f ? String(f[key]) : '';
  }

  protected setNumber(key: NumberKey, value: string | null): void {
    const n = Number(value ?? '');
    this.form.update((f) => (f ? { ...f, [key]: Number.isFinite(n) ? n : Number.NaN } : f));
    this.problem.set(null);
  }

  protected flagOf(key: FlagKey): boolean {
    return this.form()?.[key] ?? false;
  }

  protected setFlag(key: FlagKey, value: boolean): void {
    this.form.update((f) => (f ? { ...f, [key]: value } : f));
    this.problem.set(null);
  }

  protected async save(): Promise<void> {
    const body = this.form();
    if (!body) return;
    const problem = policyProblem(body);
    if (problem) {
      this.problem.set(problem);
      return;
    }
    this.saving.set(true);
    try {
      await firstValueFrom(this.api.savePasswordPolicy(body));
      this.policy.reload();
      this.toast.show('حُفظت سياسة كلمة المرور. تسري على كل كلمة مرور جديدة.', 'success');
    } catch (err) {
      this.problem.set(this.errorDisplay.messageFor(err as HttpErrorResponse));
    } finally {
      this.saving.set(false);
    }
  }
}
