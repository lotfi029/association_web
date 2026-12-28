import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { noAnswer } from '@core/errors/lost-answer';
import { PermissionService } from '@core/permissions/permission.service';
import { EmployeeApiService } from '../../services/employee-api.service';
import { EmployeeStep } from './employee-step';
import { TemporaryPassword, TemporaryPasswordResult } from './temporary-password';

/** «إعادة تعيين كلمة المرور» (association_docs#178), with the same two choices as «منح الدخول». One's own password is only
 * typed: the reset ends the reader's session, and the page would go to the sign-in before a chosen one could be copied. */
@Component({
  selector: 'app-employee-reset-step',
  imports: [TemporaryPassword, TemporaryPasswordResult],
  template: `
    @if (answer(); as reset) {
      <app-temporary-password-result [password]="reset.password" [email]="person().email" />
    } @else {
      <p class="step-note">{{ own() ? 'تُغلق جلستك الآن، فتدخل بكلمة المرور التي تكتبها ثم تغيّرها.' : 'تُغلق جلساته المفتوحة، ولا تعمل كلمة المرور القديمة بعدها.' }}</p>
      <app-temporary-password [busy]="busy()" [typedOnly]="own()" />
    }
  `,
  styleUrl: './employee-step.scss',
  providers: [{ provide: EmployeeStep, useExisting: EmployeeResetStep }],
})
export class EmployeeResetStep extends EmployeeStep {
  private readonly api = inject(EmployeeApiService);
  private readonly permissions = inject(PermissionService);
  private readonly password = viewChild(TemporaryPassword);
  protected readonly own = computed(() => this.permissions.employeeId() === this.person().id);
  /** Its password is null after a typed one. */
  protected readonly answer = signal<{ readonly password: string | null } | null>(null);

  readonly saveLabel = signal('إعادة التعيين');
  override readonly finished = computed(() => !!this.answer());
  override readonly title = computed(() => (this.answer() ? 'أُعيد تعيين كلمة المرور' : null));

  save(): void {
    const password = this.password();
    if (this.busy() || !password) return;
    const missing = password.missing();
    this.error.set(missing);
    if (!missing) void this.run(password);
  }

  private async run(password: TemporaryPassword): Promise<void> {
    const id = this.person().id;
    this.busy.set(true);
    try {
      const chosen = await password.send(
        (typed) => this.api.resetPassword(id, typed),
        () => this.api.resetPasswordWithGenerated(id),
      );
      this.answer.set({ password: chosen });
    } catch (e: unknown) {
      if (!noAnswer(e)) {
        this.error.set(this.refusal(e));
        return;
      }
      const next = { system: 'اضغط «إعادة التعيين» مرة أخرى لتظهر لك كلمة جديدة.', typed: 'اضغط «إعادة التعيين» مرة أخرى بالكلمة نفسها.' };
      this.error.set(password.lost('التغيير تم', next));
    } finally {
      this.busy.set(false);
    }
    // Also when no answer came: the password may have changed.
    if (!this.gone) this.changed.emit();
  }
}
