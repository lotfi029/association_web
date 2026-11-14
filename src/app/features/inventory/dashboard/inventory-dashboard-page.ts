import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { longDateCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { IA_PAGES, tabAllowed } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import type { InventoryDashboard } from '@data/inventory/models/dashboard.model';
import type { LowStockRow } from '@data/inventory/models/stock-report.model';
import type { DocType } from '@data/inventory/models/document.model';
import { DOC_META, DOC_TYPES } from '../documents/shared/document-rules';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsIcon, IconName } from '@ui/icon/icon';
import { AmsMenuButton, MenuItem } from '@ui/menu-button/menu-button';
import { AmsStatCard } from '@ui/stat-card/stat-card';
import { safeHttpResource } from '@util/safe-resource';

const has = (perms: PermissionService) => (p: string) => perms.has(p);

/** The «المستندات» tab of each document type. */
const DOC_TAB: Readonly<Record<DocType, string>> = {
  OpeningBalance: 'ob',
  PurchaseReceipt: 'pr',
  StockIssue: 'si',
  StockTransfer: 'st',
  StockAdjustment: 'sa',
};
const CREATE_ICON: Readonly<Record<string, IconName>> = {
  ob: 'file',
  pr: 'download',
  si: 'upload',
  st: 'arrowsLR',
  sa: 'clipboard',
};

/**
 * D4 (design v2, artboard InvOverview) — «المخزون». INV3-W5: the V3 dashboard (`GET /api/inventory/dashboard`, the caller's
 * kept warehouses): stat cards (stock value, kitchen-store value, below minimum, donations this month, in transit),
 * «تحت الحد الأدنى» (the first rows of `/reports/low-stock`, `Reports.View` or `Stock.View`), «بانتظار الإجراء» (the API's
 * drafts per document type + transfers in transit, each linking to its tab filtered) and «إنشاء مستند» (the five document
 * types) — every block and link only with its permission. No expiry and no kitchen requests in V3.
 */
@Component({
  selector: 'app-inventory-dashboard-page',
  imports: [RouterLink, AmsEmpty, AmsIcon, AmsMenuButton, AmsStatCard],
  templateUrl: './inventory-dashboard-page.html',
  styleUrl: './inventory-dashboard-page.scss',
})
export class InventoryDashboardPage {
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly has = has(this.permissions);

  protected readonly today = longDateCairo(true);
  protected readonly dashboard = safeHttpResource<InventoryDashboard>(
    () => '/api/inventory/dashboard',
  );
  /** M9 F10/R11: `.value()` throws in the error state — guarded by `hasValue()` first. */
  protected readonly d = computed(() =>
    this.dashboard.hasValue() ? this.dashboard.value() : null,
  );
  protected readonly money = money;
  /** The first below-minimum rows (AF-7: `Reports.View` or `Stock.View`). */
  protected readonly canLowStock = computed(() =>
    this.permissions.hasAny(['Inventory.Reports.View', 'Inventory.Stock.View']),
  );
  protected readonly lowStock = safeHttpResource<readonly LowStockRow[]>(() =>
    this.canLowStock()
      ? { url: '/api/inventory/reports/low-stock', params: { page: '0', pageSize: '5' } }
      : undefined,
  );
  protected readonly lowRows = computed(() =>
    this.lowStock.hasValue() ? this.lowStock.value() : [],
  );
  protected readonly dashboardError = computed(() => {
    const error = this.dashboard.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse
      ? this.errorDisplay.messageFor(error)
      : 'حدث خطأ أثناء تحميل اللوحة.';
  });

  private tabOpen(pageId: string, tabId: string): boolean {
    const t = IA_PAGES.find((p) => p.id === pageId)?.tabs.find((x) => x.id === tabId);
    return !!t && tabAllowed(t, this.has);
  }

  protected readonly canReports = computed(() => this.has('Inventory.Reports.View'));
  /** Where «عرض الكل» of the below-minimum list goes: the report, else the balances tab filtered. */
  protected readonly lowStockLink = computed<{
    path: string;
    query: Record<string, string>;
  } | null>(() => {
    const report: Record<string, string> = { m: 'inventory', r: 'low-stock' };
    const balance: Record<string, string> = { tab: 'balance', 'f.belowMinimum': 'true' };
    if (this.canReports()) return { path: '/reports', query: report };
    return this.tabOpen('stock', 'balance') ? { path: '/inventory/stock', query: balance } : null;
  });

  /** «بانتظار الإجراء»: the API's drafts per type (only types the caller may open) and the transfers in transit. */
  protected readonly drafts = computed(() => {
    const d = this.d();
    if (!d) return [];
    const rows: { key: string; label: string; count: number; query: Record<string, string> }[] =
      DOC_TYPES.filter((t) => this.tabOpen('docs', DOC_TAB[t]))
        .map((t) => ({
          key: t,
          label: `${DOC_META[t].title} — مسودة`,
          count: d.draftsByType[t] ?? 0,
          query: { tab: DOC_TAB[t], status: 'Draft' },
        }))
        .filter((x) => x.count > 0);
    if (d.inTransit > 0 && this.tabOpen('docs', 'st'))
      rows.push({
        key: 'transit',
        label: 'تحويلات في الطريق',
        count: d.inTransit,
        query: { tab: 'st', status: 'InTransit' },
      });
    return rows;
  });
  protected readonly draftTotal = computed(() => this.drafts().reduce((s, x) => s + x.count, 0));
  protected readonly entriesOpen = computed(() => this.tabOpen('docs', 'all'));

  /** «إنشاء مستند» and the header's «مستند جديد»: the five document types (the «المستندات» page's actions). */
  protected readonly create = computed<readonly (MenuItem & { icon: IconName })[]>(() => {
    // INV3-W2: the «المستندات» page's actions - each opens its tab's create window (`?new=1&type=`).
    const page = IA_PAGES.find((p) => p.id === 'docs');
    return (page?.actions ?? [])
      .filter((a) => this.has(a.permission))
      .map((a) => ({
        id: a.id,
        label: a.label,
        detail: a.detail,
        path: '/inventory/documents',
        query: { tab: a.tab, new: '1', ...(a.query ?? {}) },
        icon: CREATE_ICON[a.id] ?? 'file',
      }));
  });

  protected readonly num = number;
}
