import { HttpErrorResponse, httpResource } from '@angular/common/http';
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

const has = (perms: PermissionService) => (p: string) => perms.has(p);

/** The draft counts of «مسودات بانتظار التأكيد» — one row per document kind, linking to its tab. */
const DRAFTS: readonly { key: string; tab: string; label: string }[] = [
  { key: 'dRcv', tab: 'receipts', label: 'أذون استلام' },
  { key: 'dDst', tab: 'distributions', label: 'أذون صرف للمستفيدين' },
  { key: 'dTrf', tab: 'transfers', label: 'تحويلات' },
  { key: 'dAdj', tab: 'adjustments', label: 'تسويات' },
];
const CREATE_ICON: Readonly<Record<string, IconName>> = { receipt: 'download', distribution: 'upload', transfer: 'arrowsLR', adjustment: 'clipboard', return: 'cornerDL' };

/**
 * D4 (design v2, artboard InvOverview) — «المخزون»: the M5 dashboard (`GET /api/inventory/dashboard`, the caller's kept
 * warehouses; `needsDueThisPeriod` org-wide) as four stat cards, «تحتاج انتباهك» (below-minimum, expiring, needs due —
 * each linking to where it is handled), «مسودات بانتظار التأكيد» and «طلبات المطابخ المفتوحة» from the nav counts, and
 * «إنشاء مستند» — every block and link only with its permission.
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
  protected readonly dashboard = httpResource<InventoryDashboard>(() => '/api/inventory/dashboard');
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
    if (d.needsDueThisPeriod > 0)
      rows.push({
        id: 'needs',
        icon: 'heart',
        title: `${number(d.needsDueThisPeriod)} احتياجات مستحقة هذه الفترة`,
        meta: 'على مستوى الجمعية',
        tag: 'احتياجات',
        tagTone: 'info',
        link: this.tabOpen('bens', 'needs') ? '/beneficiaries' : null,
        linkQuery: { tab: 'needs' },
        linkLabel: 'عرض',
      });
    return rows;
  });

  /** «مسودات بانتظار التأكيد» — the draft counts of the kinds the caller may open. */
  protected readonly drafts = computed(() =>
    DRAFTS.filter((x) => this.tabOpen('invdocs', x.tab))
      .map((x) => ({ ...x, count: this.badges.count(x.key) }))
      .filter((x): x is typeof x & { count: number } => x.count !== null),
  );
  protected readonly draftTotal = computed(() => this.drafts().reduce((s, x) => s + x.count, 0));

  /** «طلبات المطابخ المفتوحة». */
  protected readonly kitchenRequests = computed(() => (this.tabOpen('kreqs', 'requests') ? this.badges.count('openReq') : null));

  /** «إنشاء مستند» and the header's «مستند جديد». */
  protected readonly create = computed<readonly (MenuItem & { icon: IconName })[]>(() => {
    const page = IA_PAGES.find((p) => p.id === 'invdocs');
    return (page?.actions ?? [])
      .filter((a) => this.has(a.permission) && this.tabOpen('invdocs', a.tab))
      .map((a) => ({ id: a.id, label: a.label, detail: a.detail, path: '/inventory/documents', query: { tab: a.tab, new: '1' }, icon: CREATE_ICON[a.id] ?? 'file' }));
  });

  protected readonly num = number;
}
