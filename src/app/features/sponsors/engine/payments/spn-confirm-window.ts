import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import type { SpnPostOptions } from '@data/sponsors/models/spn.model';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { AmsLoading } from '@ui/load-state/load-state';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { httpError } from '../spn-shared';

/**
 * PTY P6 «تأكيد» a recorded payment (`GET /api/spn/payments/{id}/post-options`, then `POST …/confirm`;
 * SponsorPayments.Record). When the API says `canPost` (the caller holds Finance.Transactions.Submit), an account may be
 * picked to post the income at once; none = a Finance Draft. A payment of an inactive sponsor is confirmed like any other
 * (the cash arrived) and stays «بانتظار الترحيل» in Finance - the SPN lists can't show that state yet (financeState is a
 * close-out follow-up), so the toast says only that the payment is confirmed. Errors show the server's sentence.
 */
@Component({
  selector: 'app-spn-confirm-window',
  imports: [AmsLoading, AmsDialog, AmsField],
  template: `
    <ams-dialog
      [open]="paymentId() !== null"
      (openChange)="!$event && closed.emit()"
      title="تأكيد الدفعة"
      [subtitle]="subtitle()"
      size="sm"
      saveLabel="تأكيد"
      [busy]="busy() || options() === null"
      (saved)="confirm()"
      testId="spn-confirm-window"
    >
      @if (loadError(); as msg) {
        <p class="confirm-error" role="alert">{{ msg }}</p>
      } @else if (options(); as o) {
        @if (o.canPost && o.accounts.length > 0) {
          <ams-field label="ترحيل مستند القبض الآن إلى الحساب" kind="select" [options]="accountOptions()" [value]="accountId()" (valueChange)="accountId.set($event ?? '')" data-testid="confirm-account" />
          <p class="confirm-note">بلا حساب: يصل مستند القبض إلى المالية مسودة «بانتظار الترحيل».</p>
        } @else {
          <p class="confirm-note">يصل مستند القبض إلى المالية مسودة «بانتظار الترحيل»، ويُرحَّل هناك.</p>
        }
        @if (error(); as msg) {
          <p class="confirm-error" role="alert" data-testid="confirm-error">{{ msg }}</p>
        }
      } @else {
        <ams-loading [compact]="true" />
      }
    </ams-dialog>
  `,
  styles: `
    .confirm-note { margin: var(--s2) 0 0; color: var(--text-3); font-size: var(--fs-sm); }
    .confirm-error { margin: var(--s3) 0 0; color: var(--danger); font-size: var(--fs-sm); }
  `,
})
export class SpnConfirmWindow {
  private readonly api = inject(SpnApiService);
  private readonly errors = inject(ErrorDisplayService);

  readonly paymentId = input<string | null>(null);
  readonly amount = input<number | null>(null);
  readonly sponsorNameAr = input<string | null>(null);
  readonly closed = output<void>();
  readonly confirmed = output<void>();

  protected readonly options = signal<SpnPostOptions | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly accountId = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly subtitle = computed(() =>
    [this.sponsorNameAr(), this.amount() === null ? null : money(this.amount())].filter(Boolean).join(' · ') || null,
  );
  protected readonly accountOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'بلا ترحيل الآن (مسودة في المالية)' },
    ...(this.options()?.accounts ?? []).map((a) => ({ value: a.id, label: `${a.nameAr} — المتاح ${money(a.available)}` })),
  ]);

  constructor() {
    effect(() => {
      const id = this.paymentId();
      untracked(() => {
        this.options.set(null);
        this.loadError.set(null);
        this.error.set(null);
        this.accountId.set('');
        if (id) void this.load(id);
      });
    });
  }

  private async load(id: string): Promise<void> {
    try {
      this.options.set(await firstValueFrom(this.api.paymentPostOptions(id)));
    } catch (e) {
      const http = httpError(e);
      this.loadError.set(http ? this.errors.messageFor(http) : 'تعذّر تحميل خيارات الترحيل.');
    }
  }

  protected async confirm(): Promise<void> {
    const id = this.paymentId();
    if (!id) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.confirmPayment(id, this.accountId() || null));
      // The opener re-reads the payment and says «رُحّلت» or «بانتظار الترحيل» (close-out B).
      this.confirmed.emit();
    } catch (e) {
      const http = httpError(e);
      this.error.set(http ? this.errors.messageFor(http) : 'تعذّر تأكيد الدفعة.');
    } finally {
      this.busy.set(false);
    }
  }
}
