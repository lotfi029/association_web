import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { NO_ANSWER, noAnswer } from '@core/errors/lost-answer';
import { roleLabel } from '@util/enum-labels';
import { AmsButton } from '@ui/button/button';
import { AmsField, type FieldOption } from '@ui/field/field';
import type { EmployeeRoleAssignment } from '../../models/employee.model';
import { EmployeeApiService } from '../../services/employee-api.service';
import { EmployeeStep } from './employee-step';
import { TemporaryPassword, TemporaryPasswordResult } from './temporary-password';

/**
 * «منح الدخول» (association_docs#177): the e-mail when the file has none, the temporary password, and a role. Saving makes
 * the calls in that order. When one fails, the ones before it stay done: the step says what was done, never makes those
 * calls again, and its button does the one that failed.
 */
@Component({
  selector: 'app-employee-grant-step',
  imports: [AmsButton, AmsField, TemporaryPassword, TemporaryPasswordResult],
  template: `
    @if (granted()) {
      <app-temporary-password-result [password]="chosen()" [email]="email()">
        @if (given(); as role) {
          <p class="step-now">أُسند إليه دور «{{ nameOf(role) }}».</p>
        }
        @if (finished() && !given() && held()?.length === 0) {
          <p class="step-warn">ليس له دور بعد، فلن يرى أي صفحة.</p>
          @if (roles()) {
            <div><ams-button (click)="giveRole.emit()" data-testid="emp-grant-role">إسناد دور</ams-button></div>
          }
        }
      </app-temporary-password-result>
    }
    @if (done().length > 0) {
      <ul class="grant-done" role="status" data-testid="emp-grant-done">
        @for (line of done(); track line) {
          <li>{{ line }}</li>
        }
      </ul>
    }
    @if (!granted()) {
      @if (email(); as address) {
        <p class="step-now">يدخل بالبريد <strong><bdi dir="ltr">{{ address }}</bdi></strong></p>
      } @else {
        <ams-field label="البريد الإلكتروني" kind="email" [ltr]="true" hint="يسجّل به الدخول، ويُحفظ في ملفه" [disabled]="busy()" [(value)]="typedEmail" data-testid="emp-grant-email" />
      }
      <app-temporary-password [busy]="busy()" />
    }
    @if (!granted() || roleFailed()) {
      @if (roles()) {
        <ams-field label="الدور" kind="select" [options]="roleOptions()" [hint]="wanted()?.description ?? ''" [disabled]="busy()" [value]="roleId()" (valueChange)="pickRole($event)" data-testid="emp-grant-roles" />
      } @else if (rolesLoading()) {
        <p class="step-note" role="status">جارٍ تحميل الأدوار…</p>
      } @else if (rolesUnread()) {
        <p class="step-note">تعذّر تحميل الأدوار. امنح الدخول الآن، وأسند الدور لاحقًا.</p>
      }
      @if (earlier(); as names) {
        <p class="step-note">أدواره السابقة ترجع معه: {{ names }}.</p>
      } @else if (!held() && !rolesLoading()) {
        <p class="step-note">أدواره السابقة، إن وُجدت، ترجع معه.</p>
      }
    }
  `,
  styleUrls: ['./employee-step.scss', './employee-grant-step.scss'],
  providers: [{ provide: EmployeeStep, useExisting: EmployeeGrantStep }],
})
export class EmployeeGrantStep extends EmployeeStep {
  /** The roles the reader may give this person; null while they are read, and for who may give none. */
  readonly roles = input<readonly EmployeeRoleAssignment[] | null>(null);
  readonly rolesLoading = input(false);
  readonly rolesUnread = input(false);
  /** The roles the person has from before; null while they are read, and when they cannot be or the reader may not. */
  readonly held = input<readonly EmployeeRoleAssignment[] | null>(null);
  /** Sign-in is on without a role: the reader wants to give one now. */
  readonly giveRole = output<void>();

  private readonly api = inject(EmployeeApiService);
  private readonly password = viewChild(TemporaryPassword);

  // ---- what is asked ----
  protected readonly typedEmail = signal('');
  protected readonly roleId = signal('');
  protected pickRole(id: string | null): void {
    this.roleId.set(id ?? '');
  }
  protected readonly wanted = computed(() => this.roles()?.find((r) => r.id === this.roleId()));
  protected readonly roleOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: this.held()?.length ? 'بلا دور إضافي' : 'اختر الدور (يمكن لاحقًا)' },
    ...(this.roles() ?? []).map((r) => ({ value: r.id, label: this.nameOf(r) })),
  ]);
  protected readonly earlier = computed(() => (this.held() ?? []).map((r) => this.nameOf(r)).join('، '));

  // ---- what was done ----
  private readonly savedEmail = signal<string | null>(null);
  protected readonly email = computed(() => this.savedEmail() ?? this.person().email);
  protected readonly granted = signal(false);
  /** The password the system chose. */
  protected readonly chosen = signal<string | null>(null);
  protected readonly given = signal<EmployeeRoleAssignment | null>(null);
  protected readonly roleFailed = signal(false);

  override readonly finished = computed(() => this.granted() && !this.roleFailed() && !this.busy());
  override readonly title = computed(() => (this.granted() ? 'فُتح الدخول' : null));
  override readonly leaveLabel = computed(() => (this.granted() ? 'إنهاء دون الدور' : null));
  readonly saveLabel = computed(() => (this.granted() ? 'إسناد الدور' : 'منح الدخول'));
  /** Said while something is left to do; once all is done, the result says it. */
  protected readonly done = computed<readonly string[]>(() =>
    this.finished()
      ? []
      : [
          ...(this.savedEmail() ? ['حُفظ البريد الإلكتروني في ملفه.'] : []),
          ...(this.granted() ? ['فُتح الدخول.'] : []),
          ...(this.roleFailed() ? ['لم يُسند الدور بعد.'] : []),
        ],
  );

  protected nameOf(role: EmployeeRoleAssignment): string {
    return roleLabel(role.name, role.nameAr);
  }

  save(): void {
    if (this.busy()) return;
    const missing = this.missing();
    this.error.set(missing);
    if (!missing) void this.run();
  }

  /** What the reader still has to write, before anything is sent. */
  private missing(): string | null {
    if (this.granted()) return this.wanted() ? null : 'اختر الدور.';
    if (!this.email() && !this.typedEmail().trim()) return 'اكتب البريد الإلكتروني. به يسجّل الموظف الدخول.';
    return this.password()!.missing();
  }

  private async run(): Promise<void> {
    let changed = false;
    this.busy.set(true);
    // Held here: it leaves the screen with the step, also while a call is out.
    const password = this.password();
    try {
      if (!this.email()) {
        await this.saveEmail(this.typedEmail().trim());
        changed = true;
      }
      if (password) {
        // Refused or unanswered, sign-in may be on already, so the file is read again either way.
        changed = true;
        await this.grant(password);
      }
      const role = this.wanted();
      if (role) await this.give(role);
    } catch (e: unknown) {
      this.error.set(this.sentence(e, password));
    } finally {
      this.busy.set(false);
      if (changed && !this.gone) this.changed.emit();
    }
  }

  /** The API takes the whole file, so the other facts go as they are. */
  private async saveEmail(email: string): Promise<void> {
    const { id, firstNameAr, lastNameAr, departmentId, hireDate, dateOfBirth, phoneNumber, address, notes } = this.person();
    await firstValueFrom(this.api.update(id, { firstNameAr, lastNameAr, departmentId, hireDate, dateOfBirth, email, phoneNumber, address, notes }));
    this.savedEmail.set(email);
  }

  private async grant(password: TemporaryPassword): Promise<void> {
    const id = this.person().id;
    const chosen = await password.send(
      (typed) => this.api.grantAccess(id, typed),
      () => this.api.grantAccessWithGeneratedPassword(id),
    );
    this.chosen.set(chosen);
    this.granted.set(true);
  }

  private async give(role: EmployeeRoleAssignment): Promise<void> {
    try {
      await firstValueFrom(this.api.assignRole(this.person().id, role.id));
    } catch (e: unknown) {
      this.roleFailed.set(true);
      throw e;
    }
    this.roleFailed.set(false);
    this.given.set(role);
  }

  private sentence(e: unknown, password: TemporaryPassword | undefined): string {
    if (!noAnswer(e)) return this.refusal(e);
    if (this.granted() || !this.email() || !password) return `${NO_ANSWER}. أعد المحاولة.`;
    return password.lost('الدخول فُتح', {
      system: 'ارجع إلى الملف: إن كان الدخول مفعّلًا فاستخدم «إعادة تعيين كلمة المرور».',
      typed: 'ارجع إلى الملف لتتأكد.',
    });
  }
}
