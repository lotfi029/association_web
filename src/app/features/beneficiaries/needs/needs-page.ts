import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import type { BeneficiarySummary, NeedSummary } from '@data/beneficiaries/models/beneficiary.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { docStatusPill } from '@ui/status-flow/status-flow';

const COLUMNS: readonly TableColumn[] = [
  { key: 'beneficiary', label: 'المستفيد' },
  { key: 'product', label: 'الصنف' },
  { key: 'requiredQuantity', label: '#الكمية', numeric: true },
  { key: 'frequency', label: 'التكرار' },
  { key: 'period', label: 'من — إلى' },
  { key: 'status', label: 'الحالة' },
];

const FREQUENCY_LABELS: Record<string, string> = {
  OneTime: 'مرة واحدة',
  Weekly: 'أسبوعي',
  Monthly: 'شهري',
  Quarterly: 'ربع سنوي',
};

interface NeedRow extends NeedSummary {
  readonly beneficiaryName: string;
}

/**
 * M2 — `/beneficiaries/needs` (prototype `vNeeds`), the global cross-beneficiary table. There is
 * no flat "list every need" endpoint (confirmed against `NeedContracts.cs`/`BeneficiaryEndpoints.cs`
 * — only `GET /api/beneficiaries/{id}/needs` and `GET /api/needs/{id}` exist), so this page loads
 * every beneficiary once, then fetches each one's needs and flattens the results — a deliberate
 * composition of existing endpoints, not a workaround, and small enough at this dataset's size to
 * be a reasonable N+1. The prototype's own "issued in period" progress meter is not shown — see
 * `NeedSummary`'s doc comment (`data/beneficiaries/models/beneficiary.model.ts`) for why that data
 * isn't available from this module's own contracts.
 */
@Component({
  selector: 'app-needs-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsPill, AmsReasonDialog, AmsCellTemplateDirective, AmsTable],
  templateUrl: './needs-page.html',
  styleUrl: './needs-page.scss',
})
export class NeedsPage {
  private readonly needsApi = inject(NeedsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly BeneficiariesPermissions = BeneficiariesPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly columns = COLUMNS;
  protected readonly docStatusPill = docStatusPill;

  protected readonly beneficiaries = httpResource<readonly BeneficiarySummary[]>(() => '/api/beneficiaries?includeInactive=true');

  private readonly needsByBeneficiary = signal<ReadonlyMap<string, readonly NeedSummary[]>>(new Map());
  protected readonly loadingNeeds = signal(true);
  private readonly requestedBeneficiaryIds = new Set<string>();

  protected readonly rows = computed<readonly NeedRow[]>(() => {
    const beneficiaries = this.beneficiaries.value() ?? [];
    const byId = new Map(beneficiaries.map((b) => [b.id, b.fullNameAr]));
    const rows: NeedRow[] = [];
    for (const [beneficiaryId, needs] of this.needsByBeneficiary()) {
      const beneficiaryName = byId.get(beneficiaryId) ?? beneficiaryId;
      for (const n of needs) rows.push({ ...n, beneficiaryName });
    }
    return rows;
  });

  constructor() {
    effect(() => {
      const beneficiaries = this.beneficiaries.value();
      if (beneficiaries) this.loadAll(beneficiaries);
    });
  }

  private async loadAll(beneficiaries: readonly BeneficiarySummary[]): Promise<void> {
    this.loadingNeeds.set(true);
    const pending = beneficiaries.filter((b) => !this.requestedBeneficiaryIds.has(b.id));
    const results = await Promise.all(
      pending.map(async (b) => {
        this.requestedBeneficiaryIds.add(b.id);
        try {
          return [b.id, await firstValueFrom(this.needsApi.byBeneficiary(b.id))] as const;
        } catch {
          return [b.id, [] as readonly NeedSummary[]] as const;
        }
      }),
    );
    if (results.length > 0) {
      const next = new Map(this.needsByBeneficiary());
      for (const [id, needs] of results) next.set(id, needs);
      this.needsByBeneficiary.set(next);
    }
    this.loadingNeeds.set(false);
  }

  private reloadAll(): void {
    this.requestedBeneficiaryIds.clear();
    const beneficiaries = this.beneficiaries.value();
    if (beneficiaries) this.loadAll(beneficiaries);
  }

  protected rowId = (row: NeedRow) => row.id;
  protected cellText = (row: NeedRow, key: string): string => {
    switch (key) {
      case 'beneficiary':
        return row.beneficiaryName;
      case 'product':
        return this.referenceStore.products().get(row.productId)?.nameAr ?? row.productId;
      case 'requiredQuantity':
        return String(row.requiredQuantity);
      case 'frequency':
        return FREQUENCY_LABELS[row.frequency] ?? row.frequency;
      case 'period':
        return `${row.startDate} — ${row.endDate ?? 'مفتوح'}`;
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  protected readonly actionId = signal<string | null>(null);
  protected readonly actionError = signal<string | null>(null);
  protected readonly cancelDialog = viewChild.required(AmsReasonDialog);
  private pendingCancelId: string | null = null;

  protected async pause(row: NeedRow): Promise<void> {
    await this.runAction(row.id, () => this.needsApi.pause(row.id));
  }

  protected async resume(row: NeedRow): Promise<void> {
    await this.runAction(row.id, () => this.needsApi.resume(row.id));
  }

  protected async complete(row: NeedRow): Promise<void> {
    await this.runAction(row.id, () => this.needsApi.complete(row.id));
  }

  protected askCancel(row: NeedRow): void {
    this.pendingCancelId = row.id;
    this.cancelDialog()
      .request()
      .then((reason) => {
        if (reason === null || !this.pendingCancelId) return;
        const id = this.pendingCancelId;
        this.runAction(id, () => this.needsApi.cancel(id, reason));
      });
  }

  private async runAction(id: string, action: () => ReturnType<NeedsApiService['pause']>): Promise<void> {
    this.actionId.set(id);
    this.actionError.set(null);
    try {
      await firstValueFrom(action());
      this.reloadAll();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.actionId.set(null);
    }
  }
}
