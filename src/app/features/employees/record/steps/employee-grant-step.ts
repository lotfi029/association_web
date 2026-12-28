import { afterNextRender, Component, computed, ElementRef, inject, Injector, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { NO_ANSWER, noAnswer } from '@core/errors/lost-answer';
import { PasswordRulesApiService } from '@data/identity/password-rules-api.service';
import { meetsPasswordRules, passwordRulesText } from '@data/identity/password-rules-text';
import { roleLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsChoiceCards, type ChoiceCard } from '@ui/choice-cards/choice-cards';
import { AmsField, type FieldOption } from '@ui/field/field';
import type { EmployeeRoleAssignment } from '../../models/employee.model';
import { EmployeeApiService } from '../../services/employee-api.service';
import { EmployeeStep } from './employee-step';

type How = 'system' | 'typed';
const HOW: readonly (ChoiceCard & { readonly value: How })[] = [
  { value: 'system', label: 'يختارها النظام', description: 'تظهر لك مرة واحدة لتعطيها للموظف' },
  { value: 'typed', label: 'أكتبها أنا', description: 'يغيّرها الموظف عند أول دخول' },
];

/**
 * «منح الدخول» (association_docs#177): the e-mail when the file has none, the temporary password, and a role. Saving makes
 * the calls in that order. When one fails, the ones before it stay done: the step says what was done, never makes those
 * calls again, and its button does the one that failed. The password lives in this component only, so it goes with it.
 */
@Component({
  selector: 'app-employee-grant-step',
  imports: [AmsButton, AmsChoiceCards, AmsField],
  template: `
    @if (granted()) {
      <div class="grant-result" #result tabindex="-1" data-testid="emp-grant-result">
        @if (chosen(); as password) {
          <div class="grant-password">
            <span>كلمة المرور المؤقتة. تظهر الآن فقط، فانسخها قبل الإغلاق.</span>
            <div>
              <bdi dir="ltr" data-testid="emp-grant-password">{{ password }}</bdi>
              <ams-button (click)="copy(password)">نسخ</ams-button>
            </div>
          </div>
        } @else {
          <p class="grant-ok">حُفظت كلمة المرور التي كتبتها.</p>
        }
        <p class="step-now">يدخل بالبريد <strong><bdi dir="ltr">{{ email() }}</bdi></strong>، ويغيّر كلمة المرور عند أول دخول.</p>
        @if (given(); as role) {
          <p class="step-now">أُسند إليه دور «{{ nameOf(role) }}».</p>
        }
        @if (finished() && !given() && held()?.length === 0) {
          <p class="step-warn">ليس له دور بعد، فلن يرى أي صفحة.</p>
          @if (roles()) {
            <div><ams-button (click)="giveRole.emit()" data-testid="emp-grant-role">إسناد دور</ams-button></div>
          }
        }
      </div>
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
      <div class="step-field">
        <strong>كلمة المرور المؤقتة</strong>
        <ams-choice-cards label="كلمة المرور المؤقتة" [options]="how" [value]="choice()" (valueChange)="choice.set($any($event))" [disabled]="busy()" />
      </div>
      @if (choice() === 'typed') {
        <ams-field label="كلمة المرور" kind="password" autocomplete="new-password" [hint]="rulesText()" [disabled]="busy()" [(value)]="typedPassword" data-testid="emp-grant-typed" />
      }
    }
    @if (!granted() || roleFailed()) {
      @if (roles()) {
        <ams-field label="الدور" kind="select" [options]="roleOptions()" [hint]="wanted()?.description ?? ''" [disabled]="busy()" [value]="roleId()" (valueChange)="roleId.set($any($event) ?? '')" data-testid="emp-grant-roles" />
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
  private readonly rulesApi = inject(PasswordRulesApiService);
  private readonly toast = inject(ToastBus);
  private readonly injector = inject(Injector);
  private readonly result = viewChild<ElementRef<HTMLElement>>('result');

  // ---- what is asked ----
  protected readonly how = HOW;
  protected readonly choice = signal<How>('system');
  protected readonly typedEmail = signal('');
  protected readonly typedPassword = signal('');
  protected readonly roleId = signal('');
  protected readonly wanted = computed(() => this.roles()?.find((r) => r.id === this.roleId()));
  protected readonly roleOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: this.held()?.length ? 'بلا دور إضافي' : 'اختر الدور (يمكن لاحقًا)' },
    ...(this.roles() ?? []).map((r) => ({ value: r.id, label: this.nameOf(r) })),
  ]);
  protected readonly earlier = computed(() => (this.held() ?? []).map((r) => this.nameOf(r)).join('، '));

  private readonly savedRules = safeRxResource({
    params: () => (this.choice() === 'typed' ? true : undefined),
    stream: () => this.rulesApi.get(),
  });
  /** No password was used before this one, so the rule about repeating is left out. Undefined when the rules were not read:
   * then only the server judges the password. */
  private readonly rules = computed(() => {
    const saved = this.savedRules.value();
    return saved && { ...saved, historyCount: 0 };
  });
  protected readonly rulesText = computed(() => (this.rules() ? passwordRulesText(this.rules()!) : ''));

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
    if (this.choice() === 'system') return null;
    if (!this.typedPassword()) return 'اكتب كلمة المرور.';
    const rules = this.rules();
    return rules && !meetsPasswordRules(rules, this.typedPassword()) ? `كلمة المرور ${passwordRulesText(rules)}` : null;
  }

  private async run(): Promise<void> {
    let changed = false;
    this.busy.set(true);
    try {
      if (!this.email()) {
        await this.saveEmail(this.typedEmail().trim());
        changed = true;
      }
      if (!this.granted()) {
        // Refused or unanswered, sign-in may be on already, so the file is read again either way.
        changed = true;
        await this.grant();
      }
      const role = this.wanted();
      if (role) await this.give(role);
    } catch (e: unknown) {
      this.error.set(this.sentence(e));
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

  private async grant(): Promise<void> {
    const id = this.person().id;
    if (this.choice() === 'typed') await firstValueFrom(this.api.grantAccess(id, this.typedPassword()));
    else this.chosen.set((await firstValueFrom(this.api.grantAccessWithGeneratedPassword(id))).password);
    this.typedPassword.set('');
    this.granted.set(true);
    // The pressed button is gone or changed: the focus goes to the answer, which is then read out.
    if (!this.gone) afterNextRender(() => this.result()?.nativeElement.focus(), { injector: this.injector });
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

  private sentence(e: unknown): string {
    if (!noAnswer(e)) return this.refusal(e);
    if (this.granted() || !this.email()) return `${NO_ANSWER}. أعد المحاولة.`;
    return this.choice() === 'typed'
      ? `${NO_ANSWER}، وقد يكون الدخول فُتح. ارجع إلى الملف لتتأكد.`
      : `${NO_ANSWER}، وقد يكون الدخول فُتح دون أن تصلك كلمة المرور. ارجع إلى الملف: إن كان الدخول مفعّلًا فاستخدم «إعادة تعيين كلمة المرور».`;
  }

  protected async copy(password: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(password);
      this.toast.show('نُسخت كلمة المرور', 'success');
    } catch {
      this.toast.show('تعذّر النسخ. حدّد كلمة المرور وانسخها بنفسك.', 'danger');
    }
  }
}
