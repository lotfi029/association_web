import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import type { ProgramRef } from '@core/nav/close-program';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import type { SpnCloseCheck } from '@data/sponsors/models/spn.model';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsFundPicker } from '@ui/fund-picker/fund-picker';
import { AmsLoading } from '@ui/load-state/load-state';
import { todayCairo } from '@util/date';
import { PICK_PROGRAM, needsProgram } from '@util/fund-tree';
import { ToastBus } from '@util/toast-bus';
import { httpError } from '../spn-shared';

interface Closing {
  readonly id: string;
  readonly nameAr: string;
  readonly fundId: string;
  readonly check: SpnCloseCheck;
}

/**
 * «إغلاق البرنامج» (`GET …/close-check`, then `POST …/close`, dated today; association_docs#221). An empty pocket asks for nothing but the
 * confirmation. Money left in it moves in the same press, one transfer for each account that holds it: where to and why are asked, and only
 * whoever may take money out of pockets is offered it. Documents that wait stop it: they are posted or cancelled first.
 */
@Component({
  selector: 'app-spn-close-window',
  imports: [AmsDialog, AmsField, AmsFundPicker, AmsLoading],
  template: `
    <ams-dialog
      [open]="true"
      (openChange)="!$event && dismissed.emit()"
      [title]="closing() ? 'إغلاق برنامج «' + closing()!.nameAr + '»' : 'إغلاق البرنامج'"
      [subtitle]="moves() ? 'بقي في جيبه مال، فاختر أين يذهب.' : null"
      size="md"
      [saveLabel]="saveLabel()"
      [showSave]="closing() !== null && blocked() === null"
      [danger]="true"
      [busy]="busy()"
      (saved)="close()"
      testId="spn-close-window"
    >
      @if (closing(); as c) {
        @if (blocked(); as why) {
          <p class="close-line" role="alert" data-testid="spn-close-blocked">{{ why }}</p>
        } @else {
          @if (moves()) {
            <div class="close-left" data-testid="spn-close-left">
              <span>بقي في الجيب</span>
              <strong data-money>{{ money(c.check.balance) }}</strong>
              @for (p of c.check.parts; track p.accountNameAr) {
                <span>{{ p.accountNameAr }}: {{ money(p.amount) }}</span>
              }
            </div>
            <ams-fund-picker label="ينتقل المال إلى" data-testid="spn-close-to" [funds]="funds.all()" [not]="c.fundId" [hint]="after()" [disabled]="busy()" [value]="toFundId()" (valueChange)="setTo($event)" />
            <ams-field kind="textarea" label="السبب" data-testid="spn-close-reason" [disabled]="busy()" [value]="reason()" (valueChange)="setReason($any($event) ?? '')" />
          }
          <p class="close-line">تنتهي اليوم استحقاقات البرنامج وإسناداته وعضوياته، ولا يُفتح بعد إغلاقه.</p>
        }
      } @else if (!error()) {
        <ams-loading [compact]="true" />
      }
      @if (error(); as message) {
        <p class="close-error" role="alert" data-testid="spn-close-error">{{ message }}</p>
      }
    </ams-dialog>
  `,
  styles: `
    .close-left { display: grid; gap: var(--s1); margin-block-end: var(--s4); padding: var(--s4); border: 1px solid var(--accent-bd); border-radius: var(--r-card); background: var(--band-bg); color: var(--text-2); }
    .close-left strong { color: var(--heading); font-family: var(--font-num); font-size: var(--fs-kpi); }
    .close-line { margin: var(--s3) 0 0; }
    .close-error { margin: var(--s3) 0 0; color: var(--danger); }
    ams-fund-picker { margin-block-end: var(--s3); }
  `,
})
export class SpnCloseWindow {
  private readonly api = inject(SpnApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly funds = inject(FundScopeStore);
  protected readonly money = money;

  readonly program = input.required<ProgramRef>();
  /** Left without closing the program. */
  readonly dismissed = output<void>();
  readonly done = output<void>();

  protected readonly closing = signal<Closing | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  private readonly picked = signal<string | null>(null);
  protected readonly toFundId = computed(() => this.picked() ?? this.funds.all().find((f) => f.kind === 'General')?.id ?? null);
  protected readonly reason = signal('');

  /** Why it can't be closed now; null when it can. */
  protected readonly blocked = computed<string | null>(() => {
    const check = this.closing()?.check;
    if (!check) return null;
    if (check.waiting > 0) return `على جيب البرنامج مستندات تنتظر الترحيل، وعددها ${number(check.waiting)}. رحّلها أو ألغها أولًا.`;
    if (check.hasMoney && !(check.canMove && this.funds.canRead())) return 'بقي في جيب البرنامج مال، ونقله يحتاج صلاحية إخراج المال من جيوب البرامج.';
    return null;
  });
  protected readonly moves = computed(() => !!this.closing()?.check.hasMoney && this.blocked() === null);
  protected readonly saveLabel = computed(() => (this.moves() ? `نقل ${money(this.closing()?.check.balance).replace(/\.$/, '')} وإغلاق البرنامج` : 'إغلاق البرنامج'));
  protected readonly after = computed(() => {
    const to = this.funds.all().find((f) => f.id === this.toFundId());
    const left = this.closing()?.check.balance;
    return to && left && !needsProgram(this.funds.all(), to.id) ? `يصبح رصيد «${to.nameAr}» ${money(to.balance + left)}` : '';
  });

  constructor() {
    effect(() => {
      const program = this.program();
      untracked(() => void this.load(program));
    });
  }

  private async load(program: ProgramRef): Promise<void> {
    try {
      const id = 'sponsorshipId' in program ? program.sponsorshipId : (await firstValueFrom(this.api.sponsorships({ fundId: program.fundId, page: 0, pageSize: 1 }))).items[0]?.id;
      if (!id) {
        this.error.set('لا برنامج لهذا الجيب.');
        return;
      }
      const [detail, check] = await Promise.all([firstValueFrom(this.api.sponsorship(id)), firstValueFrom(this.api.closeCheck(id))]);
      // The balances shown beside the choice are read now, not when the page was opened.
      if (check.hasMoney && check.canMove && this.funds.canRead()) this.funds.reload();
      this.closing.set({ id, nameAr: detail.sponsorship.nameAr, fundId: detail.sponsorship.fundId, check });
    } catch (e) {
      this.say(e, 'تعذّر تحميل بيانات الإغلاق.');
    }
  }

  protected setTo(id: string | null): void {
    this.picked.set(id ?? '');
    this.error.set(null);
  }
  protected setReason(value: string): void {
    this.reason.set(value);
    this.error.set(null);
  }

  protected async close(): Promise<void> {
    const c = this.closing();
    if (!c || this.busy() || this.blocked()) return;
    const toFundId = this.toFundId();
    const reason = this.reason().trim();
    if (this.moves()) {
      const problem = !toFundId ? 'اختر الصندوق الذي ينتقل إليه المال.' : needsProgram(this.funds.all(), toFundId) ? PICK_PROGRAM : !reason ? 'اكتب السبب.' : null;
      this.error.set(problem);
      if (problem) return;
    }
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.close(c.id, todayCairo(), this.moves() && toFundId ? { toFundId, reason } : null));
      this.toast.show(this.moves() ? 'نُقل المال وأُغلق البرنامج.' : 'أُغلق البرنامج.', 'success');
      this.funds.reload();
      this.done.emit();
    } catch (e) {
      this.say(e, 'تعذّر إغلاق البرنامج.');
    } finally {
      this.busy.set(false);
    }
  }

  private say(e: unknown, otherwise: string): void {
    const http = httpError(e);
    this.error.set(http ? this.errors.messageFor(http) : otherwise);
  }
}
