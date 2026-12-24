import { Component, inject, linkedSignal, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { FormField, form, required, submit } from '@angular/forms/signals';
import { AuthService } from '@core/auth/auth.service';
import { readSignOutNotice } from '@core/auth/sign-out-notice';
import { hasCode } from '@core/errors/api-error';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { I18nService } from '@core/i18n/i18n.service';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import { SIGN_IN_ERROR_ID, SignInFrame } from '../sign-in-frame/sign-in-frame';

interface LoginModel {
  userNameOrEmail: string;
  password: string;
}

/**
 * The backend accepts a username or email in the same field (`Login.cs`'s
 * `LoginCommand.UserNameOrEmail`). Exactly three failures are distinguished, and only three
 * (G5): `Auth.InvalidCredentials` covers both an unknown user and a locked account on purpose
 * (FIX-2 closed a user-enumeration/timing leak by merging them) — this screen must not try to be
 * more specific than that. `mustChangePassword: true` on a successful login routes straight to
 * `/change-password`.
 */
@Component({
  selector: 'app-login-page',
  imports: [FormField, AmsButton, AmsField, SignInFrame],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class LoginPage {
  private readonly authService = inject(AuthService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly scopeStore = inject(ScopeStore);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly navBadges = inject(NavBadgeService);

  protected readonly t = (key: string) => this.i18n.t(key);

  private readonly model = signal<LoginModel>({ userNameOrEmail: '', password: '' });
  protected readonly loginForm = form(this.model, (path) => {
    required(path.userNameOrEmail, { message: 'هذا الحقل مطلوب.' });
    required(path.password, { message: 'هذا الحقل مطلوب.' });
  });

  protected readonly submitting = signal(false);
  /** Why the last try failed, until something is edited. */
  protected readonly errorMessage = linkedSignal<LoginModel, string | null>({ source: this.model, computation: () => null });
  /** That failure is about what was typed, and the server does not say in which field: both point at the one sentence. */
  protected readonly refusedBy = linkedSignal<LoginModel, string | null>({ source: this.model, computation: () => null });
  /** What a submit found missing, until the field is edited. */
  protected readonly userError = linkedSignal<string, string | null>({ source: () => this.model().userNameOrEmail, computation: () => null });
  protected readonly passwordError = linkedSignal<string, string | null>({ source: () => this.model().password, computation: () => null });

  protected readonly helpOpen = signal(false);

  /** A one-shot notice left by a deliberate sign-out elsewhere (H2's department-manager stamp
   * trap is the one case that exists so far) — read once via `localStorage`, not a toast (no
   * `<ams-toast/>` is mounted on this route at all — AUTH_ROUTES sit outside `Shell`) or router
   * state (lost on a hard `navigateByUrl`). Cleared immediately so a later, unrelated sign-out
   * or a page refresh doesn't keep re-showing it. */
  protected readonly notice = signal<string | null>(readSignOutNotice());

  protected async onSubmit(): Promise<void> {
    if (this.submitting()) return;
    this.errorMessage.set(null);
    this.refusedBy.set(null);
    this.userError.set(this.loginForm.userNameOrEmail().errors()[0]?.message ?? null);
    this.passwordError.set(this.loginForm.password().errors()[0]?.message ?? null);
    await submit(this.loginForm, async () => {
      this.submitting.set(true);
      const { userNameOrEmail, password } = this.model();
      try {
        const tokens = await firstValueFrom(this.authService.login(userNameOrEmail, password));
        // M9 F3/R4: belt-and-suspenders alongside the shell's own sign-out reset — a login
        // straight into this page with no prior sign-out (first login of a browser session, or a
        // stale tab reused after another employee's session) must not inherit anything either.
        this.scopeStore.reset();
        this.referenceStore.invalidateAll();
        this.navBadges.reset();
        if (tokens?.mustChangePassword) {
          await this.router.navigateByUrl('/change-password');
        } else {
          await this.router.navigateByUrl('/');
        }
        return;
      } catch (error: unknown) {
        if (error instanceof HttpErrorResponse) {
          if (error.status === 429) {
            this.errorMessage.set(this.i18n.t('common.tooManyRequests'));
          } else {
            // Auth.InvalidCredentials / Auth.AccessRevoked / Auth.EmployeeInactive — all three,
            // and only these three, per G5. The sentence is the server's own, as it comes;
            // this screen doesn't try to say more (see the class doc above).
            this.errorMessage.set(this.errorDisplay.refusalFor(error));
            if (hasCode(error, 'Auth.InvalidCredentials')) this.refusedBy.set(SIGN_IN_ERROR_ID);
          }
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
