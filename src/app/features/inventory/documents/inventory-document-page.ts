import { httpResource } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { IA_PAGES, tabAllowed } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AdjustmentDrawer } from '../adjustments/drawer/adjustment-drawer';
import { DistributionDrawer } from '../distributions/drawer/distribution-drawer';
import { KitchenIssueDrawer } from '../kitchen-issues/drawer/kitchen-issue-drawer';
import { ReceiptDrawer } from '../receipts/drawer/receipt-drawer';
import { ReturnDrawer } from '../returns/drawer/return-drawer';
import { TransferDrawer } from '../transfers/drawer/transfer-drawer';

/** A document kind (the DA-1 `type` names) → its Arabic name, its list tab (whose guard it keeps), its read and fields. */
interface DocKind {
  readonly label: string;
  readonly page: string;
  readonly tab: string;
  readonly url: (id: string) => string;
  readonly number: string;
  readonly date: string;
  readonly warehouse: string;
}

export const INVENTORY_DOC_KINDS: Readonly<Record<string, DocKind>> = {
  receipt: { label: 'إذن استلام', page: 'invdocs', tab: 'receipts', url: (id) => `/api/inventory/receipts/${id}`, number: 'receiptNumber', date: 'receiptDate', warehouse: 'warehouseId' },
  distribution: { label: 'إذن صرف لمستفيد', page: 'invdocs', tab: 'distributions', url: (id) => `/api/inventory/distributions/${id}`, number: 'distributionNumber', date: 'distributionDate', warehouse: 'warehouseId' },
  transfer: { label: 'تحويل مخزني', page: 'invdocs', tab: 'transfers', url: (id) => `/api/inventory/transfers/${id}`, number: 'transferNumber', date: 'dispatchDate', warehouse: 'sourceWarehouseId' },
  adjustment: { label: 'تسوية مخزنية', page: 'invdocs', tab: 'adjustments', url: (id) => `/api/inventory/adjustments/${id}`, number: 'adjustmentNumber', date: 'adjustmentDate', warehouse: 'warehouseId' },
  return: { label: 'مرتجع', page: 'invdocs', tab: 'returns', url: (id) => `/api/inventory/returns/${id}`, number: 'returnNumber', date: 'returnDate', warehouse: 'warehouseId' },
  'kitchen-issue': { label: 'إذن صرف للمطبخ', page: 'kreqs', tab: 'issues', url: (id) => `/api/inventory/kitchen-issues/${id}`, number: 'number', date: '', warehouse: 'warehouseId' },
};

/**
 * D4 (design v2, artboard InvDoc; plan §1.2 `/inventory/documents/:type/:id`): one inventory document as a page — the
 * breadcrumb back to its list, the kind, its number and status, warehouse · date, then today's drawer of that kind
 * rendered inline (`amsDrawerPage`: every tab, action — confirm, cancel, edit, lines, attachments — and its history,
 * unchanged). Guarded like the kind's own list (its IA tab); a kind the caller can't read → /not-authorized, a
 * document outside the caller's scope reads «غير موجود أو خارج نطاقك» (the API's 404).
 */
@Component({
  selector: 'app-inventory-document-page',
  imports: [RouterLink, AmsDrawerPage, AmsIcon, AmsPill, AdjustmentDrawer, DistributionDrawer, KitchenIssueDrawer, ReceiptDrawer, ReturnDrawer, TransferDrawer],
  templateUrl: './inventory-document-page.html',
  styleUrl: './inventory-document-page.scss',
})
export class InventoryDocumentPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly refs = inject(ReferenceStore);

  protected readonly type = toSignal(this.route.paramMap.pipe(map((p) => p.get('type') ?? '')), { initialValue: this.route.snapshot.paramMap.get('type') ?? '' });
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
  protected readonly kind = computed(() => INVENTORY_DOC_KINDS[this.type()] ?? null);

  /** The kind's list tab — its guard, and the breadcrumb target. */
  private readonly listTab = computed(() => {
    const k = this.kind();
    const page = k ? IA_PAGES.find((p) => p.id === k.page) : null;
    return page && k ? { page, tab: page.tabs.find((t) => t.id === k.tab) ?? null } : null;
  });
  protected readonly allowed = computed(() => {
    const t = this.listTab()?.tab;
    return !!t && tabAllowed(t, (p) => this.permissions.has(p));
  });
  protected readonly back = computed(() => {
    const l = this.listTab();
    return l ? { path: l.page.path, query: { tab: this.kind()!.tab }, label: l.page.title ?? l.page.label } : null;
  });

  protected readonly detail = httpResource<Record<string, unknown>>(() => {
    const k = this.kind();
    const id = this.id();
    return k && id && this.allowed() ? k.url(id) : undefined;
  });

  protected readonly head = computed(() => {
    const k = this.kind();
    const d = this.detail.value();
    if (!k || !d) return null;
    const status = String(d['status'] ?? '');
    const wh = d[k.warehouse] as string | undefined;
    const date = d[k.date] as string | null | undefined;
    return {
      number: String(d[k.number] ?? ''),
      status: docStatusPill(status),
      meta: [wh ? (this.refs.warehouses().get(wh)?.nameAr ?? '') : '', date ? formatDateOnly(date) : ''].filter(Boolean).join(' · '),
    };
  });

  protected readonly notFound = computed(() => {
    const e = this.detail.error() as { status?: number } | undefined;
    return !!e && (e.status === 404 || e.status === 403);
  });

  constructor() {
    if (!this.kind() || !this.allowed()) void this.router.navigateByUrl('/not-authorized', { replaceUrl: true });
  }

  protected reload(): void {
    this.detail.reload();
  }

  protected toList(): void {
    const b = this.back();
    if (b) void this.router.navigate([b.path], { queryParams: b.query });
  }
}
