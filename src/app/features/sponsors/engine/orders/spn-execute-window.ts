import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { FundAsk, type FundConsent } from '@data/finance/fund-short';
import type { FundCheck } from '@data/finance/models/fund-check.model';
import type { SpnExecuteCheck } from '@data/sponsors/models/spn.model';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { enumLabel } from '@util/enum-labels';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsFundNote } from '@ui/fund-note/fund-note';
import { AmsFundOffer } from '@ui/fund-offer/fund-offer';
import { httpError } from '../spn-shared';

/**
 * PTY P6 «تنفيذ» a cash order (`GET /api/spn/orders/{id}/execute-check`, then `POST …/execute`; SponsorOrders.Prepare).
 * The totals (the API gives totals, not a per-pocket draw - P6 deviation): the order, what the sponsors' money can pay
 * (caps applied), the shortfall. When short, two choices: «رفض التنفيذ» (default - nothing is sent) or «الباقي من أموال
 * الجمعية» (only with `canChargeAssociation` from the API AND SponsorOrders.ChargeAssociation here): the association's
 * money in the same fund pays the rest, which must be covered, and a reason is required. An account (only when the API
 * says `canPost`) posts the expense at once; none = a Finance Draft. Every refusal shows the server's sentence inline
 * (a fund that is short offers the general fund's money first, `FundAsk`; e.g. Party.Inactive, Party.AccountClosed, Party.AssociationInsufficient, Finance.InsufficientBalance).
 */
@Component({
  selector: 'app-spn-execute-window',
  imports: [AmsDialog, AmsField, AmsFundNote, AmsFundOffer],
  template: `
    <ams-dialog
      [open]="orderId() !== null"
      (openChange)="!$event && closed.emit()"
      title="تنفيذ أمر الصرف"
      size="md"
      saveLabel="تنفيذ"
      [showSave]="!refused() && ask.short() === null"
      [busy]="busy() || check() === null"
      (saved)="execute()"
      testId="spn-execute-window"
    >
      @if (loadError(); as msg) {
        <p class="exec-error" role="alert">{{ msg }}</p>
      } @else if (check(); as c) {
        <dl class="review" data-testid="spn-execute-figures">
          <dt>إجمالي الأمر</dt><dd>{{ money(c.total) }}</dd>
          <dt>أموال الكفلاء المتاحة</dt><dd>{{ money(c.sponsorsAvailable) }}</dd>
          <dt>العجز</dt><dd [class.late-value]="c.shortfall > 0" data-testid="spn-execute-shortfall">{{ money(c.shortfall) }}</dd>
        </dl>
        @if (ask.short(); as short) {
          <ams-fund-offer [short]="short" [money]="money" [busy]="busy()" action="تنفيذ" nothingDone="لم يُنفَّذ الأمر، ولم يتحرك مال." (accepted)="ask.accept($event)" (declined)="ask.clear()" />
        } @else if (fund(); as f) {
          <ams-fund-note [fund]="f" [money]="money" />
        }

        @if (c.shortfall > 0) {
          <fieldset class="exec-choice" data-testid="spn-execute-choice">
            <legend>أموال الكفلاء لا تكفي — ماذا نفعل؟</legend>
            <label class="exec-choice__opt">
              <input type="radio" name="spn-exec-choice" [checked]="choice() === 'Refuse'" (change)="choose('Refuse')" data-testid="choice-refuse" />
              رفض التنفيذ
            </label>
            @if (mayChargeAssociation()) {
              <label class="exec-choice__opt">
                <input type="radio" name="spn-exec-choice" [checked]="choice() === 'AssociationPaysRest'" (change)="choose('AssociationPaysRest')" data-testid="choice-association" />
                {{ choiceLabel }}
              </label>
            }
          </fieldset>
          @if (choice() === 'AssociationPaysRest') {
            <dl class="review">
              <dt>يدفع الكفلاء</dt><dd>{{ money(c.sponsorsAvailable) }}</dd>
              <dt>تدفع الجمعية الباقي</dt><dd>{{ money(c.shortfall) }}</dd>
              <dt>المتاح من أموال الجمعية في الصندوق</dt><dd [class.late-value]="c.associationAvailable < c.shortfall">{{ money(c.associationAvailable) }}</dd>
            </dl>
            <ams-field label="السبب" kind="textarea" [value]="reason()" (valueChange)="reason.set($any($event) ?? '')" data-testid="execute-reason" />
          }
        }

        @if (c.canPost && c.accounts.length > 0 && !refused()) {
          <ams-field label="ترحيل مستند الصرف الآن من الحساب" kind="select" [options]="accountOptions()" [value]="accountId()" (valueChange)="setAccount($any($event) ?? '')" data-testid="execute-account" />
          <p class="exec-note">بلا حساب: يصل مستند الصرف إلى المالية مسودة «بانتظار الترحيل».</p>
        }

        @if (error(); as msg) {
          <p class="exec-error" role="alert" data-testid="execute-error">{{ msg }}</p>
        }
      } @else {
        <div class="loading">جارٍ التحميل…</div>
      }
    </ams-dialog>
  `,
  styles: `
    .exec-choice { display: grid; gap: var(--s2); margin: var(--s3) 0; padding: var(--s3); border: 1px solid var(--border); border-radius: var(--r-sm); min-width: 0; }
    .exec-choice legend { padding: 0 var(--s1); color: var(--heading); font-weight: 600; }
    .exec-choice__opt { display: flex; align-items: center; gap: var(--s2); cursor: pointer; }
    .exec-note { margin: var(--s1) 0 0; color: var(--text-3); font-size: var(--fs-sm); }
    .exec-error { margin: var(--s3) 0 0; color: var(--danger); font-size: var(--fs-sm); }
    .late-value { color: var(--danger); }
  `,
})
export class SpnExecuteWindow {
  private readonly api = inject(SpnApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly choiceLabel = enumLabel('chargeChoice', 'AssociationPaysRest');

  readonly orderId = input<string | null>(null);
  /** association_docs#138: the order's fund check, read by the order's window. */
  readonly fund = input<FundCheck | null>(null);
  readonly closed = output<void>();
  readonly executed = output<void>();

  protected readonly check = signal<SpnExecuteCheck | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly choice = signal<'Refuse' | 'AssociationPaysRest'>('Refuse');
  protected readonly reason = signal('');
  protected readonly accountId = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** The order's fund was short for the expense posted at once. */
  protected readonly ask = new FundAsk();

  protected readonly mayChargeAssociation = computed(
    () => (this.check()?.canChargeAssociation ?? false) && this.permissions.has(BeneficiariesPermissions.SponsorOrders.ChargeAssociation),
  );
  protected readonly accountOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'بلا ترحيل الآن (مسودة في المالية)' },
    ...(this.check()?.accounts ?? []).map((a) => ({ value: a.id, label: `${a.nameAr} — المتاح ${money(a.available)}` })),
  ]);
  /** Short with «رفض التنفيذ» chosen: the window offers no execute at all (nothing is sent). */
  protected readonly refused = computed(() => (this.check()?.shortfall ?? 0) > 0 && this.choice() === 'Refuse');

  constructor() {
    effect(() => {
      const id = this.orderId();
      untracked(() => {
        this.check.set(null);
        this.loadError.set(null);
        this.error.set(null);
        this.ask.clear();
        this.choice.set('Refuse');
        this.reason.set('');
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

  protected choose(choice: 'Refuse' | 'AssociationPaysRest'): void {
    this.choice.set(choice);
    this.ask.clear();
  }
  protected setAccount(id: string): void {
    this.accountId.set(id);
    this.ask.clear();
  }

  protected async execute(consent: FundConsent | null = null): Promise<void> {
    const id = this.orderId();
    const c = this.check();
    if (!id || !c || this.refused()) return;
    const charge = c.shortfall > 0 && this.choice() === 'AssociationPaysRest';
    if (charge && !this.reason().trim()) {
      this.error.set('اكتب سبب صرف الباقي من أموال الجمعية.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.ask.clear();
    try {
      await firstValueFrom(this.api.executeOrder(id, {
        choice: charge ? 'AssociationPaysRest' : 'Own',
        reason: charge ? this.reason().trim() : null,
        accountId: this.accountId() || null,
        consent,
      }));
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
