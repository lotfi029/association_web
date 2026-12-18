import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { forkJoin } from 'rxjs';
import { formatDateOnly, monthStartCairo, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { PartyAccountsApiService, type PartyStatementParams } from '@data/finance/party-accounts-api.service';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { financeErrorMessage } from '../shared/finance-errors';
import { FREE_POCKET, pocketKey, pocketLabel } from './party-view';

/**
 * PTY P6 the party statement window (`GET /api/finance/party-accounts/{id}/statement?from&to&fundId&sponsorshipId`):
 * opening, the rows with their running balance, closing, and «بانتظار الترحيل» under them. Default period: this month.
 * Print through `ams-print-page` (the letterhead); CSV (`?format=csv`) only with Finance.Reports.Export. A reader
 * without Finance.Transactions.View gets null amounts - «—», never 0.
 */
@Component({
  selector: 'app-party-statement-window',
  imports: [AmsButton, AmsDateRange, AmsDialog, AmsField, AmsPrintPage],
  templateUrl: './party-statement-window.html',
  styleUrl: './party-accounts.scss',
})
export class PartyStatementWindow {
  private readonly api = inject(PartyAccountsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly date = formatDateOnly;
  protected readonly enumLabel = enumLabel;
  protected readonly free = FREE_POCKET;

  readonly accountId = input<string | null>(null);
  readonly closed = output<void>();

  protected readonly canExport = computed(() => this.permissions.has(FinancePermissions.Reports.Export));
  protected readonly from = signal(monthStartCairo());
  protected readonly to = signal(todayCairo());
  protected readonly pocket = signal('');

  constructor() {
    effect(() => {
      if (!this.accountId()) return;
      untracked(() => {
        this.from.set(monthStartCairo());
        this.to.set(todayCairo());
        this.pocket.set('');
        this.exportError.set(null);
      });
    });
  }

  private readonly pockets = safeRxResource({
    params: () => this.accountId() ?? undefined,
    stream: ({ params }) => this.api.pockets(params),
  });
  protected readonly pocketOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الجيوب' },
    ...(this.pockets.value() ?? []).map((p) => ({ value: pocketKey(p.fundId, p.sponsorshipId), label: `${p.fundNameAr} — ${pocketLabel(p)}` })),
  ]);

  private readonly query = computed<PartyStatementParams>(() => {
    const [fundId, sponsorshipId] = this.pocket() ? this.pocket().split('|') : ['', ''];
    return { from: this.from() || null, to: this.to() || null, fundId: fundId || null, sponsorshipId: sponsorshipId || null };
  });

  protected readonly statement = safeRxResource({
    params: () => (this.accountId() ? { id: this.accountId()!, q: this.query() } : undefined),
    stream: ({ params }) => forkJoin({ s: this.api.statement(params.id, params.q) }),
  });
  protected readonly data = computed(() => this.statement.value()?.s ?? null);
  protected readonly loadError = computed(() => {
    const e = this.statement.error();
    return e ? financeErrorMessage(e, this.errorDisplay) : null;
  });

  protected print(): void {
    window.print();
  }

  protected readonly exporting = signal(false);
  protected readonly exportError = signal<string | null>(null);
  protected async exportCsv(): Promise<void> {
    const id = this.accountId();
    if (!id || !this.canExport()) return;
    this.exporting.set(true);
    this.exportError.set(null);
    try {
      await this.api.downloadStatementCsv(id, this.query());
    } catch (e) {
      this.exportError.set(this.errorDisplay.messageFor(e as HttpErrorResponse));
    } finally {
      this.exporting.set(false);
    }
  }

  protected onOpenChange(open: boolean): void {
    if (!open) this.closed.emit();
  }
}
