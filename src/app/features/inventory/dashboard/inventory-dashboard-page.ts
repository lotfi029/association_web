import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { longDateCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { IA_PAGES, tabAllowed } from '@core/nav/ia';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import type { InventoryDashboard } from '@data/inventory/models/dashboard.model';
import { AmsAttentionList, AttentionItem } from '@ui/attention-list/attention-list';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsIcon, IconName } from '@ui/icon/icon';
import { AmsMenuButton, MenuItem } from '@ui/menu-button/menu-button';
import { AmsStatCard } from '@ui/stat-card/stat-card';
import { safeHttpResource } from '@util/safe-resource';

const has = (perms: PermissionService) => (p: string) => perms.has(p);

/** INV2-S8 — «بانتظار الإجراء»: the open stock entries and counts, each linking to its list filtered (the nav counts). */
const DRAFTS: readonly { key: string; page: string; tab: string; path: string; query: Readonly<Record<string, string>>; label: string }[] = [
  { key: 'dEnt', page: 'stockentries', tab: 'entries', path: '/inventory/stock-entries', query: { status: 'Draft' }, label: 'حركات مسودة' },
  { key: 'trEnt', page: 'stockentries', tab: 'entries', path: '/inventory/stock-entries', query: { status: 'InTransit' }, label: 'تحويلات في الطريق' },
  { key: 'dCnt', page: 'counts', tab: 'counts', path: '/inventory/stock-counts', query: { status: 'Draft' }, label: 'جرد مسودة' },
  { key: 'pendKrr', page: 'kreqs', tab: 'returns', path: '/inventory/kitchen-requests', query: { tab: 'returns' }, label: 'مرتجعات مطبخ بانتظار الاستلام' },
];
const CREATE_ICON: Readonly<Record<string, IconName>> = {
  receipt: 'download',
  issue: 'upload',
  transfer: 'arrowsLR',
  'issue-family': 'heart',
  'issue-kitchen': 'chef',
  count: 'clipboard',
};

/**
 * D4 (design v2, artboard InvOverview) — «المخزون»: the M5 dashboard (`GET /api/inventory/dashboard`, the caller's kept
 * warehouses) as four stat cards, «تحتاج انتباهك» (below-minimum, expiring —
 * each linking to where it is handled), «بانتظار الإجراء» (INV2-S8: draft entries, transfers in transit, draft counts,
 * kitchen returns waiting) and «طلبات المطابخ المفتوحة» from the nav counts, and «إنشاء حركة» — every block and link only
 * with its permission.
 */
@Component({
  selector: 'app-inventory-dashboard-page',
  imports: [RouterLink, AmsAttentionList, AmsEmpty, AmsIcon, AmsMenuButton, AmsStatCard],
  templateUrl: './inventory-dashboard-page.html',
  styleUrl: './inventory-dashboard-page.scss',
})
export class InventoryDashboardPage {
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly badges = inject(NavBadgeService);
  private readonly has = has(this.permissions);

  protected readonly today = longDateCairo(true);
  protected readonly dashboard = safeHttpResource<InventoryDashboard>(() => '/api/inventory/dashboard');
  /** M9 F10/R11: `.value()` throws in the error state — guarded by `hasValue()` first. */
  protected readonly d = computed(() => (this.dashboard.hasValue() ? this.dashboard.value() : null));
  protected readonly value = computed(() => (this.d() ? money(this.d()!.totalStockValue) : ''));
  protected readonly dashboardError = computed(() => {
    const error = this.dashboard.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ أثناء تحميل اللوحة.';
  });

  private tabOpen(pageId: string, tabId: string): boolean {
    const t = IA_PAGES.find((p) => p.id === pageId)?.tabs.find((x) => x.id === tabId);
    return !!t && tabAllowed(t, this.has);
  }

  protected readonly canReports = computed(() => this.has('Inventory.Reports.View'));

  /** «تحتاج انتباهك». */
  protected readonly attention = computed<AttentionItem[]>(() => {
    const d = this.d();
    if (!d) return [];
    const rows: AttentionItem[] = [];
    const reports = this.canReports();
    if (d.productsBelowMinimum > 0)
      rows.push({
        id: 'low-stock',
        icon: 'alertCircle',
        title: `${number(d.productsBelowMinimum)} أصناف تحت الحد الأدنى`,
        meta: 'رصيدها أقل من الحد الأدنى المحدد للصنف',
        tag: 'تحت الحد',
        tagTone: 'warning',
        link: reports ? '/reports' : this.tabOpen('stock', 'stock') ? '/inventory/stock' : null,
        linkQuery: reports ? { m: 'inventory', r: 'low-stock' } : { tab: 'stock' },
        linkLabel: 'عرض',
      });
    if (d.batchesExpiringSoon > 0)
      rows.push({
        id: 'expiring',
        icon: 'clock',
        title: `${number(d.batchesExpiringSoon)} دفعات قاربت على الانتهاء`,
        meta: 'الأقرب انتهاءً أولًا',
        tag: 'قريبة الانتهاء',
        tagTone: 'danger',
        link: reports ? '/reports' : this.tabOpen('stock', 'batches') ? '/inventory/stock' : null,
        linkQuery: reports ? { m: 'inventory', r: 'expiring-stock' } : { tab: 'batches' },
        linkLabel: 'عرض',
      });
    return rows;
  });

  /** «بانتظار الإجراء» — the counts of the lists the caller may open. */
  protected readonly drafts = computed(() =>
    DRAFTS.filter((x) => this.tabOpen(x.page, x.tab))
      .map((x) => ({ ...x, count: this.badges.count(x.key) }))
      .filter((x): x is typeof x & { count: number } => x.count !== null),
  );
  protected readonly draftTotal = computed(() => this.drafts().reduce((s, x) => s + x.count, 0));
  protected readonly entriesOpen = computed(() => this.tabOpen('stockentries', 'entries'));

  /** «طلبات المطابخ المفتوحة». */
  protected readonly kitchenRequests = computed(() => (this.tabOpen('kreqs', 'requests') ? this.badges.count('openReq') : null));

  /** «إنشاء حركة» and the header's «حركة جديدة»: the stock entry form (the IA actions) and a new count. */
  protected readonly create = computed<readonly (MenuItem & { icon: IconName })[]>(() => {
    const page = IA_PAGES.find((p) => p.id === 'stockentries');
    const items: (MenuItem & { icon: IconName })[] = (page?.actions ?? [])
      .filter((a) => this.has(a.permission))
      .map((a) => ({ id: a.id, label: a.label, detail: a.detail, path: '/inventory/stock-entries/new', query: { ...(a.query ?? {}) }, icon: CREATE_ICON[a.id] ?? 'file' }));
    if (this.has('Inventory.StockCounts.Create')) {
      items.push({ id: 'count', label: 'جرد جديد', detail: 'عدّ الأرصدة ومطابقتها', path: '/inventory/stock-counts/new', query: {}, icon: CREATE_ICON['count'] });
    }
    return items;
  });

  protected readonly num = number;
}
