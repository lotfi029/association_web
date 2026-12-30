import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { number } from '@core/format/format';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { IA_PAGES, tabAllowed } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { InventoryDashboard } from '@data/inventory/models/dashboard.model';
import { receiptOfOrder } from '@data/inventory/order-step';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsAttentionList, type AttentionItem } from '@ui/attention-list/attention-list';
import { AmsCard } from '@ui/card/card';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsMenuButton, type MenuItem } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsStatCard } from '@ui/stat-card/stat-card';
import { todayCairo } from '@util/date';
import { safeHttpResource } from '@util/safe-resource';
import { DocumentWindow } from '../documents/window/document-window';
import { LendingSteps } from '../lending/lending-steps';
import { RetirementForms } from '../lending/retirement-forms';
import { type OverviewSection, overviewWork } from './overview-work';

const URL = '/api/inventory/dashboard';
/** The most rows of a section. */
const MOST_ROWS = 3;

interface Figure {
  readonly label: string;
  readonly value: string | null;
  readonly path: string | null;
  readonly query: Record<string, string> | null;
}

/**
 * «نظرة عامة» of the inventory (association_docs#248, `Inventory.Dashboard.View`): five figures, each the number of rows of the list it opens; then
 * «المطلوب الآن», what waits for the person in sections (`overview-work.ts`), late work first. A section shows three rows, fewer in a small window
 * (`ams-page-frame`), and «عرض الكل» opens its list. The button of a row opens the window its own page has for it, over this page.
 */
@Component({
  selector: 'app-inventory-dashboard-page',
  imports: [
    AmsAttentionList, AmsCard, AmsIcon, AmsLoadError, AmsLoading, AmsMenuButton, AmsPageFrame, AmsStatCard, DocumentWindow, LendingSteps, RetirementForms, RouterLink,
  ],
  templateUrl: './inventory-dashboard-page.html',
  styleUrl: './inventory-dashboard-page.scss',
})
export class InventoryDashboardPage {
  private readonly permissions = inject(PermissionService);
  private readonly scope = inject(ScopeStore);
  private readonly router = inject(Router);
  private readonly orders = inject(PURCHASE_ORDER_WINDOW);
  private readonly has = (p: string): boolean => this.permissions.has(p);

  // ─── the figures ─────────────────────────────────────────────────────────────────────────────────────────────────────
  /** The warehouse picked in the header (`null`: all of them; `undefined`: not known yet). It narrows the lists of the devices and the
   * documents and never the items, and each figure follows its list. */
  private readonly warehouse = computed(() => (this.scope.warehouseScopeSettled() ? this.scope.selectedWarehouseId() : undefined));
  private readonly everywhere = safeHttpResource<InventoryDashboard>(() => URL);
  private readonly inWarehouse = safeHttpResource<InventoryDashboard>(() => {
    const warehouseId = this.warehouse();
    return warehouseId ? { url: URL, params: { warehouseId } } : undefined;
  });
  protected readonly figuresFailed = computed(() => !!this.everywhere.error() || !!this.inWarehouse.error());
  protected retryFigures(): void {
    this.everywhere.reload();
    this.inWarehouse.reload();
  }

  private opens(pageId: string, tabId: string): boolean {
    const tab = IA_PAGES.find((p) => p.id === pageId)?.tabs.find((t) => t.id === tabId);
    return !!tab && tabAllowed(tab, this.has);
  }

  protected readonly figures = computed<readonly Figure[]>(() => {
    const all = this.everywhere.value();
    const warehouse = this.warehouse();
    const here = warehouse === undefined ? undefined : warehouse ? this.inWarehouse.value() : all;
    const [items, documents] = ['/inventory/items', '/inventory/documents'];
    const seesLow = this.opens('items', 'items') && this.permissions.hasAny([InventoryPermissions.Stock.View, InventoryPermissions.Reports.View]);
    const today = todayCairo();
    const thisMonth = { status: 'Submitted', from: `${today.slice(0, 8)}01`, to: today };
    const figure = (label: string, value: number | undefined, may: boolean, path: string, query: Record<string, string> | null): Figure =>
      ({ label, value: value === undefined ? null : number(value), path: may ? path : null, query: may ? query : null });
    return [
      figure('عدد الأصناف', all?.itemCount, this.opens('items', 'items'), items, null),
      figure('تحت حد الطلب', all?.belowMinimum, seesLow, items, { list: 'low' }),
      figure('أجهزة لدى الأسر', here?.devicesWithFamilies, this.opens('lend', 'units'), '/inventory/lending', { tab: 'units', list: 'OnLoan' }),
      figure('استلام هذا الشهر', here?.receiptsThisMonth, this.opens('docs', 'pr'), documents, { tab: 'pr', ...thisMonth }),
      figure('صرف هذا الشهر', here?.issuesThisMonth, this.opens('docs', 'si'), documents, { tab: 'si', ...thisMonth }),
    ];
  });

  // ─── «مستند جديد» ────────────────────────────────────────────────────────────────────────────────────────────────────
  /** The types the person may create, as on «المستندات», which opens the window of the one picked. */
  protected readonly create = computed<readonly MenuItem[]>(() =>
    (IA_PAGES.find((p) => p.id === 'docs')?.actions ?? [])
      .filter((a) => this.has(a.permission))
      .map((a) => ({ id: a.id, label: a.label, detail: a.detail, path: '/inventory/documents', query: { tab: a.tab, new: '1', ...(a.query ?? {}) } })),
  );

  // ─── «المطلوب الآن» ───────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly mostRows = MOST_ROWS;
  private readonly frame = viewChild(AmsPageFrame);
  /** How many rows of each section are in sight. */
  protected readonly shown = computed(() => this.frame()?.shownRows() ?? MOST_ROWS);
  protected readonly work = overviewWork();
  protected rows(section: OverviewSection): readonly AttentionItem[] {
    return section.tasks.slice(0, MOST_ROWS).map((t) => ({
      id: t.id, title: t.title, meta: t.meta, late: t.late, actions: [{ id: 'start', label: t.button, variant: 'primary' }],
      ...(t.late ? { tag: 'متأخر', tagTone: 'danger' as const } : {}),
    }));
  }

  /** The document open over the page; `receive`: with the receipt of the transfer on top. */
  protected readonly document = signal<{ readonly id: string; readonly receive: boolean } | null>(null);
  /** Once: a document read again never opens the receipt a second time. */
  protected receiveOpened(): void {
    this.document.update((d) => d && { ...d, receive: false });
  }
  private readonly loans = viewChild.required<LendingSteps>('loans');
  private readonly requests = viewChild.required<RetirementForms>('requests');

  protected start(section: OverviewSection, id: string): void {
    const start = section.tasks.find((t) => t.id === id)?.start;
    switch (start?.do) {
      case 'receive-transfer':
        return this.document.set({ id: start.id, receive: true });
      case 'return':
        return void this.loans().start('return', start.id);
      case 'receive-order':
        return void this.router.navigate(['/inventory/documents/new'], { queryParams: receiptOfOrder(start.id) });
      case 'open-order':
        return this.orders.open(start.id, { side: 'inventory', changed: () => this.reread() });
      case 'buy':
        return this.work.buy(start.shortages);
      case 'document':
        if (start.action === 'edit') return void this.router.navigate(['/inventory/documents', start.id], { queryParams: { edit: '1' } });
        return this.document.set({ id: start.id, receive: false });
      case 'retire':
        return this.requests().start('retire', start.request);
    }
  }
  /** Something was done: the work and the figures may both have changed. */
  protected reread(): void {
    this.work.reload();
    this.retryFigures();
  }

  constructor() {
    this.scope.ensureWarehouseScopeLoaded();
  }
}
