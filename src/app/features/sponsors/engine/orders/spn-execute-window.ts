import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { FundAsk, type FundConsent } from '@data/finance/fund-short';
import type { FundCheck } from '@data/finance/models/fund-check.model';
import type { SpnExecuteCheck } from '@data/sponsors/models/spn.model';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { AmsLoading } from '@ui/load-state/load-state';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsFundNote } from '@ui/fund-note/fund-note';
import { AmsFundOffer } from '@ui/fund-offer/fund-offer';
import { httpError } from '../spn-shared';

/**
 * «تنفيذ» a cash order (`GET /api/spn/orders/{id}/execute-check`, then `POST …/execute`; SponsorOrders.Prepare), paid from the program's
 * own pocket (association_docs#222).
 * - Whoever may post (`canPost`) picks the account, and the order is executed and paid in one press. A short pocket offers the general
 *   fund's money (`FundAsk`); declined, nothing happened and the order stays unpaid.
 * - Anyone else executes it, and its document waits in Finance: the order is «بانتظار الترحيل» until it is posted.
 */
@Component({
  selector: 'app-spn-execute-window',
  imports: [AmsLoading, AmsDialog, AmsField, AmsFundNote, AmsFundOffer],
  template: `
    <ams-dialog
      [open]="orderId() !== null"
      (openChange)="!$event && closed.emit()"
      title="تنفيذ أمر الصرف"
      size="md"
      [saveLabel]="check()?.canPost ? 'تنفيذ وصرف' : 'تنفيذ'"
      [showSave]="ask.short() === null && mayExecute()"
      [busy]="busy() || check() === null"
      (saved)="execute()"
      testId="spn-execute-window"
    >
      @if (loadError(); as msg) {
        <p class="exec-error" role="alert">{{ msg }}</p>
      } @else if (check(); as c) {
        <dl class="review" data-testid="spn-execute-figures">
          <dt>إجمالي الأمر</dt><dd>{{ money(c.total) }}</dd>
        </dl>
        <p class="exec-note">الصرف من جيب البرنامج نفسه.</p>
        @if (ask.short(); as short) {
          <ams-fund-offer [short]="short" [money]="money" [busy]="busy()" action="تنفيذ" nothingDone="لم يُنفَّذ الأمر، ولم يتحرك مال." (accepted)="ask.accept($event)" (declined)="ask.clear()" />
        } @else if (fund(); as f) {
          <ams-fund-note [fund]="f" [money]="money" />
        }
        @if (!c.canPost) {
          <p class="exec-note" data-testid="spn-execute-waits">لا يخرج المال الآن: يبقى الأمر «بانتظار الترحيل» حتى يرحّله من يملك صلاحية الترحيل في المالية.</p>
        } @else if (c.accounts.length > 0) {
          <ams-field label="الصرف من حساب" kind="select" [options]="accountOptions()" [value]="accountId()" (valueChange)="setAccount($event ?? '')" data-testid="execute-account" />
        } @else {
          <p class="exec-error" role="alert" data-testid="spn-execute-no-account">لا حساب نشط يُصرف منه.</p>
        }

        @if (error(); as msg) {
          <p class="exec-error" role="alert" data-testid="execute-error">{{ msg }}</p>
        }
      } @else {
        <ams-loading [compact]="true" />
      }
    </ams-dialog>
  `,
  styles: `
    .exec-note { margin: var(--s1) 0 0; color: var(--text-3); font-size: var(--fs-sm); }
    .exec-error { margin: var(--s3) 0 0; color: var(--danger); font-size: var(--fs-sm); }
  `,
})
export class SpnExecuteWindow {
  private readonly api = inject(SpnApiService);
  private readonly errors = inject(ErrorDisplayService);
  protected readonly money = money;

  readonly orderId = input<string | null>(null);
  /** association_docs#138: the order's fund check, read by the order's window. */
  readonly fund = input<FundCheck | null>(null);
  readonly closed = output<void>();
  readonly executed = output<void>();

  protected readonly check = signal<SpnExecuteCheck | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly accountId = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** The order's fund was short for the expense posted at once. */
  protected readonly ask = new FundAsk();

  protected readonly accountOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'اختر الحساب' },
    ...(this.check()?.accounts ?? []).map((a) => ({ value: a.id, label: `${a.nameAr} — المتاح ${money(a.available)}` })),
  ]);
  /** Whoever may post pays from an account; with none there is nothing to press. */
  protected readonly mayExecute = computed(() => {
    const c = this.check();
    return !c?.canPost || c.accounts.length > 0;
  });

  constructor() {
    effect(() => {
      const id = this.orderId();
      untracked(() => {
        this.check.set(null);
        this.loadError.set(null);
        this.error.set(null);
        this.ask.clear();
        this.accountId.set('');
        if (id) void this.load(id);
      });
    });
  }

  private async load(id: string): Promise<void> {
    try {
      this.check.set(await firstValueFrom(this.api.executeCheck(id)));
    } catch (e) {
      const http = httpError(e);
      this.loadError.set(http ? this.errors.messageFor(http) : 'تعذّر تحميل بيانات التنفيذ.');
    }
  }

  protected setAccount(id: string): void {
    this.accountId.set(id);
    this.error.set(null);
    this.ask.clear();
  }

  protected async execute(consent: FundConsent | null = null): Promise<void> {
    const id = this.orderId();
    const c = this.check();
    if (!id || !c || !this.mayExecute()) return;
    if (c.canPost && !this.accountId()) {
      this.error.set('اختر الحساب الذي يُصرف منه.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.ask.clear();
    try {
      await firstValueFrom(this.api.executeOrder(id, { accountId: this.accountId() || null, consent }));
      // The order window reloads the order and says whether the expense was posted (close-out B).
      this.executed.emit();
    } catch (e) {
      if (this.ask.met(e, (answer) => this.execute(answer))) return;
      const http = httpError(e);
      this.error.set(http ? this.errors.messageFor(http) : 'تعذّر تنفيذ الأمر.');
    } finally {
      this.busy.set(false);
    }
  }
}
