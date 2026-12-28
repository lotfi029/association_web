import { Component, computed, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { IdleService } from '@core/auth/idle.service';
import { TokenStore } from '@core/auth/token-store';
import { noAnswer } from '@core/errors/lost-answer';
import { PermissionService } from '@core/permissions/permission.service';
import { EmployeeApiService } from '../../services/employee-api.service';
import { EmployeeStep } from './employee-step';
import { TemporaryPassword, TemporaryPasswordResult } from './temporary-password';

/** «إعادة تعيين كلمة المرور» (association_docs#178), with the same two choices as «منح الدخول». A reset of one's own password
 * ends the reader's session, and any call after it would lead to the sign-in page before the new password is copied. So the
 * session is held as it was (`TokenStore.endHere`), nothing is read again, and `EmployeeRecord` asks before it is left. */
@Component({
  selector: 'app-employee-reset-step',
  imports: [TemporaryPassword, TemporaryPasswordResult],
  template: `
    @if (answer(); as reset) {
      <app-temporary-password-result [password]="reset.password" [email]="person().email" [own]="reset.own" />
    } @else {
      <p class="step-note">{{ own() ? 'تُغلق جلستك على كل الأجهزة، فتدخل من جديد بكلمة المرور الجديدة ثم تغيّرها.' : 'تُغلق جلساته المفتوحة، ولا تعمل كلمة المرور القديمة بعدها.' }}</p>
      <app-temporary-password [busy]="busy()" [own]="own()" />
    }
  `,
  styleUrl: './employee-step.scss',
  providers: [{ provide: EmployeeStep, useExisting: EmployeeResetStep }],
  host: { '(window:beforeunload)': 'onClosing($event)' },
})
export class EmployeeResetStep extends EmployeeStep {
  private readonly api = inject(EmployeeApiService);
  private readonly permissions = inject(PermissionService);
  private readonly tokens = inject(TokenStore);
  private readonly idle = inject(IdleService);
  private readonly password = viewChild(TemporaryPassword);
  protected readonly own = computed(() => this.permissions.employeeId() === this.person().id);
  /** Its password is null after a typed one; `own` means that the reader's session is over. */
  readonly answer = signal<{ readonly password: string | null; readonly own: boolean } | null>(null);

  readonly saveLabel = signal('إعادة التعيين');
  override readonly finished = computed(() => !!this.answer());
  override readonly title = computed(() => (this.answer() ? 'أُعيد تعيين كلمة المرور' : null));

  constructor() {
    super();
    // However the step goes, the held session does not outlive it: the sign-in page could send nothing.
    inject(DestroyRef).onDestroy(() => {
      if (this.answer()?.own) this.tokens.clear();
    });
  }

  save(): void {
    const password = this.password();
    if (this.busy() || !password) return;
    const missing = password.missing();
    this.error.set(missing);
    if (!missing) void this.run(password);
  }

  private async run(password: TemporaryPassword): Promise<void> {
    const id = this.person().id;
    const own = this.own();
    this.busy.set(true);
    try {
      const chosen = await password.send(
        (typed) => this.api.resetPassword(id, typed),
        () => this.api.resetPasswordWithGenerated(id),
      );
      if (own && !this.gone) {
        this.tokens.endHere();
        this.idle.stop();
      }
      this.answer.set({ password: chosen, own });
    } catch (e: unknown) {
      if (!noAnswer(e)) {
        this.error.set(this.refusal(e));
        return;
      }
      const next = { system: 'اضغط «إعادة التعيين» مرة أخرى لتظهر لك كلمة جديدة.', typed: 'اضغط «إعادة التعيين» مرة أخرى بالكلمة نفسها.' };
      // The next press is then refused as signed out, and the reader is taken to the sign-in page without the password.
      const locked = own && password.how() === 'system' ? ' إن ظهرت لك صفحة الدخول فقد تغيّرت، فاطلب ممن يدير حسابات الموظفين أن يعيد تعيينها.' : '';
      this.error.set(password.lost('التغيير تم', next) + locked);
    } finally {
      this.busy.set(false);
    }
    // Also when no answer came: the password may have changed. Not one's own: that read would meet the ended session.
    if (!this.gone && !own) this.changed.emit();
  }

  /** Closing the tab and a reload are the browser's own way out, with its own question. */
  protected onClosing(event: Event): void {
    const answer = this.answer();
    if (answer ? answer.own && answer.password : this.own() && this.busy()) event.preventDefault();
  }
}
