import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { FormField, form, required, submit } from '@angular/forms/signals';
import { AuthService } from '@core/auth/auth.service';
import { writeSignOutNotice } from '@core/auth/sign-out-notice';
import { TokenStore } from '@core/auth/token-store';
import { hasCode } from '@core/errors/api-error';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PushDevice } from '@core/notifications/push-device';
import { I18nService } from '@core/i18n/i18n.service';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PasswordRulesApiService } from '@data/identity/password-rules-api.service';
import { passwordRulesText } from '@data/identity/password-rules-text';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import { safeRxResource } from '@util/safe-resource';
import { SignInFrame } from '../sign-in-frame/sign-in-frame';

interface ChangePasswordModel {
  currentPassword: string;
  newPassword: string;
}

/**
 * Reached either from `mustChangePassword: true` on login, or from the 401 backstop
 * (`detail === "must_change_password"`, G3's interceptor). A refused password shows the server's own
 * sentence with the field it is about.
 */
@Component({
  selector: 'app-change-password-page',
  imports: [FormField, AmsButton, AmsField, SignInFrame],
  templateUrl: './change-password.html',
})
export class ChangePasswordPage {
  private readonly authService = inject(AuthService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly scopeStore = inject(ScopeStore);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly navBadges = inject(NavBadgeService);
  private readonly tokenStore = inject(TokenStore);
  private readonly pushDevice = inject(PushDevice);
  private readonly rulesApi = inject(PasswordRulesApiService);

  /** Read only while a token is held: signed out, or once another tab ended the session, no call goes out. */
  private readonly savedRules = safeRxResource({
    params: () => (this.tokenStore.isAuthenticated() && !this.tokenStore.changedElsewhere() ? true : undefined),
    stream: () => this.rulesApi.get(),
  });
  /** The saved password rules in words. Empty until they are read and when the read fails: the form never waits for them,
   * and only the server checks the password. */
  protected readonly rules = computed(() => {
    const saved = this.savedRules.value();
    return saved ? passwordRulesText(saved) : '';
  });

  protected readonly t =(key: string) => this.i18n.t(key);

  private readonly model = signal<ChangePasswordModel>({ currentPassword: '', newPassword: '' });
  protected readonly changeForm = form(this.model, (path) => {
    required(path.currentPassword, { message: 'هذا الحقل مطلوب.' });
    required(path.newPassword, { message: 'هذا الحقل مطلوب.' });
  });

  protected readonly submitting = signal(false);
  /** A failure that is about neither field. */
  protected readonly errorMessage = signal<string | null>(null);
  /** What is wrong with each field, until it is edited. */
  protected readonly currentError = linkedSignal<string, string | null>({ source: () => this.model().currentPassword, computation: () => null });
  protected readonly newError = linkedSignal<string, string | null>({ source: () => this.model().newPassword, computation: () => null });

  private leaving = false;
  /** The password is changed at the next sign-in. With nobody signed in no call is sent: the cookie may be a copy (`copied-sign-in.ts`). */
  protected async leave(): Promise<void> {
    if (this.leaving) return;
    this.leaving = true;
    try {
      if (this.tokenStore.isAuthenticated()) {
        // As the shell's button: the person leaves this device (association_docs#309).
        await this.pushDevice.leave();
        await firstValueFrom(this.authService.logout());
      }
      await this.router.navigateByUrl('/login');
    } finally {
      this.leaving = false;
    }
  }

  protected async onSubmit(): Promise<void> {
    if (this.submitting()) return;
    this.errorMessage.set(null);
    this.currentError.set(this.changeForm.currentPassword().errors()[0]?.message ?? null);
    this.newError.set(this.changeForm.newPassword().errors()[0]?.message ?? null);
    await submit(this.changeForm, async () => {
      this.submitting.set(true);
      const { currentPassword, newPassword } = this.model();
      try {
        await firstValueFrom(this.authService.changePassword(currentPassword, newPassword));
        // M0.1-1: the server already bumped the security stamp and revoked every refresh token
        // for this change, so the tokens we're still holding are dead — re-login silently with
        // the new password if we know who just changed it (the normal case), otherwise this page
        // was reloaded mid-flow and there's nothing to re-login with, so just sign out cleanly.
        const pendingUserNameOrEmail = this.authService.consumePendingUserNameOrEmail();
        if (pendingUserNameOrEmail) {
          try {
            await firstValueFrom(this.authService.login(pendingUserNameOrEmail, newPassword));
            this.scopeStore.reset();
            this.referenceStore.invalidateAll();
            this.navBadges.reset();
            await this.router.navigateByUrl('/');
          } catch {
            // M9 F9/R14: the silent re-login itself failed (e.g. a race with another change), so
            // the tokens we're holding are dead regardless — never strand the user on this page
            // with revoked tokens, discard the session and route to `/login` with the same notice
            // the no-pending-username branch below already uses.
            this.authService.discardSession();
            writeSignOutNotice('password-changed');
            await this.router.navigateByUrl('/login');
          }
        } else {
          this.authService.discardSession();
          writeSignOutNotice('password-changed');
          await this.router.navigateByUrl('/login');
        }
        return;
      } catch (error: unknown) {
        if (error instanceof HttpErrorResponse) {
          const about = hasCode(error, 'Auth.CurrentPasswordIncorrect') ? this.currentError : error.status === 400 ? this.newError : this.errorMessage;
          about.set(this.errorDisplay.refusalFor(error));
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
