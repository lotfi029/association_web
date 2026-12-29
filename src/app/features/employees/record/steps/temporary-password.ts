import { afterNextRender, Component, computed, ElementRef, inject, input, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { NO_ANSWER } from '@core/errors/lost-answer';
import { PasswordRulesApiService } from '@data/identity/password-rules-api.service';
import { meetsPasswordRules, passwordRulesText } from '@data/identity/password-rules-text';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsChoiceCards, type ChoiceCard } from '@ui/choice-cards/choice-cards';
import { AmsField } from '@ui/field/field';

type How = 'system' | 'typed';
type Cards = readonly (ChoiceCard & { readonly value: How })[];
const HOW: Cards = [
  { value: 'system', label: 'يختارها النظام', description: 'تظهر لك مرة واحدة لتعطيها للموظف' },
  { value: 'typed', label: 'أكتبها أنا', description: 'يغيّرها الموظف عند أول دخول' },
];
/** The same on one's own file. */
const HOW_OWN: Cards = [
  { value: 'system', label: 'يختارها النظام', description: 'تظهر لك مرة واحدة لتنسخها' },
  { value: 'typed', label: 'أكتبها أنا', description: 'تغيّرها عند أول دخول' },
];

/** The temporary password of «منح الدخول» and «إعادة تعيين كلمة المرور» (association_docs#178): the system chooses it, or the
 * reader types it. What was typed lives in this component only, so it goes with it. */
@Component({
  selector: 'app-temporary-password',
  imports: [AmsChoiceCards, AmsField],
  template: `
    <div class="step-field">
      <strong>كلمة المرور المؤقتة</strong>
      <ams-choice-cards label="كلمة المرور المؤقتة" [options]="cards()" [value]="how()" (valueChange)="choose($event)" [disabled]="busy()" />
    </div>
    @if (how() === 'typed') {
      <ams-field label="كلمة المرور" kind="password" autocomplete="new-password" [hint]="rulesText()" [disabled]="busy()" [(value)]="typed" data-testid="emp-password-typed" />
    }
  `,
  styleUrl: './employee-step.scss',
})
export class TemporaryPassword {
  readonly busy = input(false);
  /** The reader's own password. */
  readonly own = input(false);

  private readonly rulesApi = inject(PasswordRulesApiService);
  protected readonly cards = computed(() => (this.own() ? HOW_OWN : HOW));
  readonly how = signal<How>('system');
  protected choose(how: string): void {
    this.how.set(how === 'typed' ? 'typed' : 'system');
  }
  protected readonly typed = signal('');

  private readonly savedRules = safeRxResource({
    params: () => (this.how() === 'typed' ? true : undefined),
    stream: () => this.rulesApi.get(),
  });
  /** The API does not compare a password given here with the earlier ones, so the rule about repeating is left out. Undefined
   * when the rules were not read: then only the server judges the password. */
  private readonly rules = computed(() => {
    const saved = this.savedRules.value();
    return saved && { ...saved, historyCount: 0 };
  });
  protected readonly rulesText = computed(() => (this.rules() ? passwordRulesText(this.rules()!) : ''));

  /** What the reader still has to write, before anything is sent. */
  missing(): string | null {
    if (this.how() === 'system') return null;
    if (!this.typed()) return 'اكتب كلمة المرور.';
    const rules = this.rules();
    return rules && !meetsPasswordRules(rules, this.typed()) ? `كلمة المرور ${passwordRulesText(rules)}` : null;
  }

  /** Makes the call of the choice; answers the password the system chose, or null after a typed one. */
  async send(typed: (password: string) => Observable<unknown>, generated: () => Observable<{ readonly password: string }>): Promise<string | null> {
    if (this.how() === 'system') return (await firstValueFrom(generated())).password;
    await firstValueFrom(typed(this.typed()));
    return null;
  }

  /** Said when no answer came: `done` is what may have happened, then what to do after each choice. */
  lost(done: string, next: Readonly<Record<How, string>>): string {
    const how = this.how();
    return `${NO_ANSWER}، وقد يكون ${done}${how === 'system' ? ' دون أن تصلك كلمة المرور' : ''}. ${next[how]}`;
  }
}

/** What follows it: a password the system chose shows here, once. It takes the focus, because the pressed button is gone, and
 * is then read out. */
@Component({
  selector: 'app-temporary-password-result',
  imports: [AmsButton],
  host: { tabindex: '-1', 'data-testid': 'emp-password-result' },
  template: `
    @if (password(); as chosen) {
      <div class="chosen">
        <span>كلمة المرور المؤقتة. تظهر الآن فقط، فانسخها قبل الإغلاق.</span>
        <div>
          <bdi dir="ltr" data-testid="emp-password-chosen">{{ chosen }}</bdi>
          <ams-button (click)="copy(chosen)">نسخ</ams-button>
        </div>
      </div>
    } @else {
      <p class="typed">حُفظت كلمة المرور التي كتبتها.</p>
    }
    @if (own()) {
      <p class="step-now">خرجت من النظام على كل الأجهزة. ادخل من جديد بالبريد <strong><bdi dir="ltr">{{ email() }}</bdi></strong> وبكلمة المرور {{ password() ? 'هذه' : 'التي كتبتها' }}، ثم غيّرها.</p>
    } @else {
      <p class="step-now">يدخل بالبريد <strong><bdi dir="ltr">{{ email() }}</bdi></strong>، ويغيّر كلمة المرور عند أول دخول.</p>
    }
    <ng-content />
  `,
  styleUrls: ['./employee-step.scss', './temporary-password.scss'],
})
export class TemporaryPasswordResult {
  /** Null after a typed one, which is never shown. */
  readonly password = input.required<string | null>();
  readonly email = input.required<string | null>();
  /** The reader's own: their session is over. */
  readonly own = input(false);
  private readonly toast = inject(ToastBus);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterNextRender(() => host.focus());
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
