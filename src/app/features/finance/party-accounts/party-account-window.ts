import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom, forkJoin } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { PartyPocket } from '@data/finance/models/party-account.model';
import { PartyAccountsApiService } from '@data/finance/party-accounts-api.service';
import { enumLabel } from '@util/enum-labels';
import { isMoney } from '@util/money';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { financeErrorMessage } from '../shared/finance-errors';
import { PartyMoveWindow } from './party-move-window';
import { partyStatusPill, partyTypePill, pocketLabel } from './party-view';

/**
 * PTY P6: one party account in a floating window - its header (`GET /{id}`), its pockets (`GET /{id}/pockets`) with each
 * sponsorship pocket's «حد الصرف» (`PUT /{id}/pockets/limit`, empty = no limit) and «نقل بين الجيوب» (the move window).
 * The limit and the move are shown only with Finance.PartyAccounts.Move, the move only for an active sponsor account.
 * Amounts are «—» for a reader without Finance.Transactions.View (the API sends nulls).
 */
@Component({
  selector: 'app-party-account-window',
  imports: [AmsButton, AmsDialog, AmsField, AmsPill, PartyMoveWindow],
  templateUrl: './party-account-window.html',
  styleUrl: './party-accounts.scss',
})
export class PartyAccountWindow {
  private readonly api = inject(PartyAccountsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly date = formatDateOnly;
  protected readonly enumLabel = enumLabel;
  protected readonly pocketLabel = pocketLabel;
  protected readonly partyStatusPill = partyStatusPill;
  protected readonly partyTypePill = partyTypePill;

  readonly accountId = input<string | null>(null);
  readonly closed = output<void>();
  readonly statement = output<string>();
  readonly changed = output<void>();

  protected readonly canMove = computed(() => this.permissions.has(FinancePermissions.PartyAccounts.Move));
  /** A null spend limit means «no limit» only to a money reader; to anyone else every amount is null - «—». */
  protected readonly canMoney = computed(() => this.permissions.has(FinancePermissions.Transactions.View));

  protected readonly data = safeRxResource({
    params: () => this.accountId() ?? undefined,
    stream: ({ params }) => forkJoin({ head: this.api.get(params), pockets: this.api.pockets(params) }),
  });
  protected readonly head = computed(() => this.data.value()?.head ?? null);
  protected readonly pockets = computed<readonly PartyPocket[]>(() => this.data.value()?.pockets ?? []);
  protected readonly loadError = computed(() => {
    const e = this.data.error();
    return e ? financeErrorMessage(e, this.errorDisplay) : null;
  });
  /** The band's kind line: «حساب كفيل» / «حساب أسرة» / «أموال الجمعية». */
  protected kindLabel(type: string): string {
    return type === 'Sponsor' ? 'حساب كفيل' : type === 'Family' ? 'حساب أسرة' : 'أموال الجمعية';
  }
  protected readonly isSponsor = computed(() => this.head()?.partyType === 'Sponsor');
  protected readonly canMoveHere = computed(() => this.canMove() && this.isSponsor() && this.head()?.status === 'Active' && this.pockets().length > 0);

  // ─── the spending limit of one sponsorship pocket ─────────────────────────────────────────────────────────────
  protected readonly limitPocket = signal<PartyPocket | null>(null);
  protected readonly limitOpen = computed(() => this.limitPocket() !== null);
  protected readonly limitValue = signal('');
  protected readonly limitError = signal<string | null>(null);
  protected readonly busy = signal(false);

  /** A number field emits a number (or null when emptied): kept as text, empty = no limit. */
  protected setLimitValue(value: unknown): void {
    this.limitValue.set(value === null || value === undefined ? '' : String(value));
  }

  protected editLimit(p: PartyPocket): void {
    this.limitPocket.set(p);
    this.limitValue.set(p.spendLimit === null ? '' : String(p.spendLimit));
    this.limitError.set(null);
  }

  protected async saveLimit(): Promise<void> {
    const p = this.limitPocket();
    const id = this.accountId();
    if (!p?.sponsorshipId || !id) return;
    const raw = String(this.limitValue() ?? '').trim();
    const value = raw === '' ? null : Number(raw);
    if (value !== null && (!isMoney(value, false))) {
      this.limitError.set('أدخل مبلغًا موجبًا بخانتين عشريتين على الأكثر، أو اتركه فارغًا بلا حد.');
      return;
    }
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.setLimit(id, p.fundId, p.sponsorshipId, value));
      this.toast.show(value === null ? 'أُزيل حد الصرف.' : 'حُفظ حد الصرف.', 'success');
      this.limitPocket.set(null);
      this.data.reload();
      this.changed.emit();
    } catch (e) {
      this.limitError.set(this.errorDisplay.messageFor(e as HttpErrorResponse));
    } finally {
      this.busy.set(false);
    }
  }

  // ─── the move window ────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly moveOpen = signal(false);

  protected onMoved(): void {
    this.moveOpen.set(false);
    this.data.reload();
    this.changed.emit();
  }

  protected onOpenChange(open: boolean): void {
    if (!open) this.closed.emit();
  }
}
