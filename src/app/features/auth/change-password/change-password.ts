import { Component, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { FormField, form, required, submit } from '@angular/forms/signals';
import { AuthService } from '@core/auth/auth.service';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { I18nService } from '@core/i18n/i18n.service';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';

interface ChangePasswordModel {
  currentPassword: string;
  newPassword: string;
}

/**
 * Reached either from `mustChangePassword: true` on login, or from the 401 backstop
 * (`detail === "must_change_password"`, G3's interceptor). Password-policy failures
 * (`Auth.PasswordTooShort` and its four siblings, `Auth.PasswordRejected`) are parameterised or
 * dynamic and have no Arabic entry anywhere (G3's note) — this screen renders whatever `detail`
 * the server sends for those rather than pretending to translate it, until a
 * `GET /api/policy/password`-driven client-side renderer is built.
 */
@Component({
  selector: 'app-change-password-page',
  imports: [FormField, AmsButton, AmsField],
  templateUrl: './change-password.html',
  styleUrl: './change-password.scss',
})
export class ChangePasswordPage {
  private readonly authService = inject(AuthService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);

  protected readonly t = (key: string) => this.i18n.t(key);

  private readonly model = signal<ChangePasswordModel>({ currentPassword: '', newPassword: '' });
  protected readonly changeForm = form(this.model, (path) => {
    required(path.currentPassword, { message: 'هذا الحقل مطلوب.' });
    required(path.newPassword, { message: 'هذا الحقل مطلوب.' });
  });

  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected async onSubmit(): Promise<void> {
    this.errorMessage.set(null);
    await submit(this.changeForm, async () => {
      this.submitting.set(true);
      const { currentPassword, newPassword } = this.model();
      try {
        await firstValueFrom(this.authService.changePassword(currentPassword, newPassword));
        await this.router.navigateByUrl('/employees');
        return;
      } catch (error: unknown) {
        if (error instanceof HttpErrorResponse) {
          this.errorMessage.set(this.errorDisplay.messageFor(error));
        } else {
          this.errorMessage.set(this.i18n.t('common.unexpectedError'));
        }
        return;
      } finally {
        this.submitting.set(false);
      }
    });
  }
}
