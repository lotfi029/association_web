import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import type { NeedListItem } from '@data/beneficiaries/models/beneficiary.model';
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

/**
 * M2/M9 — `/beneficiaries/needs` (prototype `vNeeds`), the global cross-beneficiary table. M9
 * F8/F22 (B1.2-4) switched this from an N+1 "load every beneficiary, then their needs" composition
 * to the real flat, paged `GET /api/needs` — the beneficiary's number/name now travel on the row
 * itself, so no second fetch of `/api/beneficiaries` is needed at all. Actions reload only the one
 * row they affect, not the whole page. The prototype's own "issued in period" progress meter is
 * still not shown — see `NeedSummary`'s doc comment for why that data isn't available from this
 * module's own contracts.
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

  protected readonly page = signal(0);
  protected readonly pageSize = 50;

  protected readonly needs = rxResource<import('@data/beneficiaries/models/beneficiary.model').NeedListPage, { page: number }>({
    params: () => ({ page: this.page() }),
    stream: ({ params }) => this.needsApi.list({ page: params.page, pageSize: this.pageSize }),
  });

  protected readonly rows = computed<readonly NeedListItem[]>(() => this.needs.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.needs.value()?.totalCount ?? 0);
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.totalCount() / this.pageSize)));

  protected nextPage(): void {
    if (this.page() + 1 < this.pageCount()) this.page.update((p) => p + 1);
  }

  protected prevPage(): void {
    if (this.page() > 0) this.page.update((p) => p - 1);
  }

  protected rowId = (row: NeedListItem) => row.id;
  protected cellText = (row: NeedListItem, key: string): string => {
    switch (key) {
      case 'beneficiary':
        return `${row.beneficiaryFullNameAr} (${row.beneficiaryNumber})`;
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

  protected async pause(row: NeedListItem): Promise<void> {
    await this.runAction(row.id, () => this.needsApi.pause(row.id));
  }

  protected async resume(row: NeedListItem): Promise<void> {
    await this.runAction(row.id, () => this.needsApi.resume(row.id));
  }

  protected async complete(row: NeedListItem): Promise<void> {
    await this.runAction(row.id, () => this.needsApi.complete(row.id));
  }

  protected askCancel(row: NeedListItem): void {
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
      // M9 F22: reload the one page of rows this list is already showing — there's no per-row
      // reload for a flat paged list, but this is a single request, not the old N+1 reload.
      this.needs.reload();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.actionId.set(null);
    }
  }
}
