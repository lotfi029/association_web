import { HttpErrorResponse } from '@angular/common/http';
import { Component, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField } from '@ui/field/field';
import type { PasswordPolicySettings } from '../models/password-policy.model';
import { PasswordPolicyApiService } from '../services/password-policy-api.service';
import { safeHttpResource } from '@util/safe-resource';

interface PolicyFormModel {
  minLength: number;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireDigit: boolean;
  requireSymbol: boolean;
  historyCount: number;
  maxAgeDays: number;
}

const EMPTY_FORM: PolicyFormModel = {
  minLength: 8,
  requireUppercase: false,
  requireLowercase: false,
  requireDigit: false,
  requireSymbol: false,
  historyCount: 5,
  maxAgeDays: 0,
};

/**
 * H6 — password policy. `PUT`'s body is flat (`PasswordPolicySettings` bound directly), but
 * `UpdatePasswordPolicyValidator` validates `c => c.Settings.MinLength` etc — the *command* wraps
 * it — so a range failure's `extensions.errors` key is `Settings.MinLength`/`Settings.HistoryCount`/
 * `Settings.MaxAgeDays` (C2: the brief called this "different nesting" from the leave policy; it is
 * in fact the SAME nesting, just a different field name each time). Client-side ranges mirror the
 * server exactly (`UpdatePasswordPolicyValidator`) so a user learns them from the form, not a 400.
 */
@Component({
  selector: 'app-settings-page',
  imports: [AmsButton, AmsCard, AmsField],
  templateUrl: './settings-page.html',
  styleUrl: './settings-page.scss',
})
export class SettingsPage {
  private readonly api = inject(PasswordPolicyApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  protected readonly policy = safeHttpResource<PasswordPolicySettings>(() => '/api/policy/password');

  protected readonly form = signal<PolicyFormModel>(EMPTY_FORM);
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly minLengthError = signal<string | null>(null);
  protected readonly historyCountError = signal<string | null>(null);
  protected readonly maxAgeDaysError = signal<string | null>(null);

  constructor() {
    // Seeds the form from the server's own values whenever the fetch resolves — matches
    // `role-drawer.ts`'s identical `effect()`-based convention for a detail-driven form.
    effect(() => {
      const value = this.policy.value();
      if (value) {
        this.form.set({
          minLength: value.minLength,
          requireUppercase: value.requireUppercase,
          requireLowercase: value.requireLowercase,
          requireDigit: value.requireDigit,
          requireSymbol: value.requireSymbol,
          historyCount: value.historyCount,
          maxAgeDays: value.maxAgeDays,
        });
      }
    });
  }

  protected updateField<K extends keyof PolicyFormModel>(key: K, value: PolicyFormModel[K]): void {
    this.form.set({ ...this.form(), [key]: value });
  }

  private validate(): boolean {
    const f = this.form();
    this.minLengthError.set(
      f.minLength < 1 || f.minLength > 128 ? 'الحد الأدنى لطول كلمة المرور يجب أن يكون بين 1 و128.' : null,
    );
    this.historyCountError.set(
      f.historyCount < 0 || f.historyCount > 24 ? 'عدد كلمات المرور المحفوظة في السجل يجب أن يكون بين 0 و24.' : null,
    );
    this.maxAgeDaysError.set(f.maxAgeDays < 0 ? 'أقصى عمر لكلمة المرور لا يمكن أن يكون سالبًا (0 = بلا انتهاء).' : null);
    return !this.minLengthError() && !this.historyCountError() && !this.maxAgeDaysError();
  }

  protected async save(): Promise<void> {
    this.formError.set(null);
    if (!this.validate()) return;
    const f = this.form();
    const body: PasswordPolicySettings = {
      minLength: f.minLength,
      requireUppercase: f.requireUppercase,
      requireLowercase: f.requireLowercase,
      requireDigit: f.requireDigit,
      requireSymbol: f.requireSymbol,
      historyCount: f.historyCount,
      maxAgeDays: f.maxAgeDays,
    };
    this.saving.set(true);
    try {
      await firstValueFrom(this.api.update(body));
      this.toast.show('تم حفظ سياسة كلمة المرور.', 'success');
      this.policy.reload();
    } catch (error: unknown) {
      if (error instanceof HttpErrorResponse) {
        // C2: the field-level range errors nest under `Settings.*`, not the flat body's own names.
        this.minLengthError.set(this.errorDisplay.fieldError(error, 'Settings.MinLength'));
        this.historyCountError.set(this.errorDisplay.fieldError(error, 'Settings.HistoryCount'));
        this.maxAgeDaysError.set(this.errorDisplay.fieldError(error, 'Settings.MaxAgeDays'));
        if (!this.minLengthError() && !this.historyCountError() && !this.maxAgeDaysError()) {
          this.formError.set(this.errorDisplay.messageFor(error));
        }
      } else {
        this.formError.set('حدث خطأ.');
      }
    } finally {
      this.saving.set(false);
    }
  }
}
