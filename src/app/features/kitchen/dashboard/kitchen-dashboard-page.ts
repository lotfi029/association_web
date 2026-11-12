import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { enumLabel } from '@util/enum-labels';
import { number } from '@core/format/format';
import type { KitchenDashboard } from '@data/kitchen/models/kitchen-report.model';
import type { MealBatchPage } from '@data/kitchen/models/meal-batch.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { RouterLink } from '@angular/router';
import { longDateCairo, todayCairo } from '@core/date/date';
import { IA_PAGES, tabAllowed } from '@core/nav/ia';
import type { ProductionOrderSummary } from '@data/kitchen/models/production-order.model';
import { AmsAttentionList, AttentionItem } from '@ui/attention-list/attention-list';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsIcon } from '@ui/icon/icon';
import { AmsMeter } from '@ui/meter/meter';
import { AmsUseBy } from '@ui/use-by/use-by';
import { SeasonBanner } from '../shared/season-banner';
import { safeHttpResource } from '@util/safe-resource';

/** «مسار الإنتاج» columns (artboard KitToday) — the kitchen's orders by stage. */
const PIPELINE: readonly { id: string; label: string; statuses: readonly string[]; producedToday?: boolean }[] = [
  { id: 'waiting', label: 'بانتظار المواد', statuses: ['AwaitingMaterials', 'AwaitingPurchase', 'MaterialsRejected'] },
  { id: 'ready', label: 'جاهز للإنتاج', statuses: ['Ready'] },
  { id: 'produced', label: 'أُنتج اليوم', statuses: ['Produced'], producedToday: true },
];

/** D6 (design v2, artboard KitToday) — «المطبخ اليوم»: the season banner, «ما يلزم الآن» (the five dashboard counts,
 * each linking to where it is handled), «الوجبات الجاهزة الآن», «مسار الإنتاج» (`Kitchen.Production.View`), the expired
 * raw materials table, and «خطة إنتاج جديدة» — every block and link with its permission.
 *
 * M8 — `/kitchen/dashboard` (K10/R7). 5 metrics read verbatim from `KitchenDashboard`'s own
 * contract (`Kitchen.Dashboard.View`, kitchen-scoped) — unlike Inventory's own dashboard, every
 * count here is kitchen-scoped, with no org-wide exemption. "Meals on hand" is not part of the
 * dashboard's own DTO — it reuses M7's `GET /api/meal-batches?onlyAvailable=true`, the same source
 * the meal-batches list already reads, filtered to the scoped kitchen when one is selected. */
@Component({
  selector: 'app-kitchen-dashboard-page',
  imports: [RouterLink, AmsAttentionList, AmsCard, AmsEmpty, AmsIcon, AmsMeter, AmsUseBy, SeasonBanner],
  templateUrl: './kitchen-dashboard-page.html',
  styleUrl: './kitchen-dashboard-page.scss',
})
export class KitchenDashboardPage {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly number = number;

  /** M9 C5: gated on `kitchenScopeLoaded()` so this never fires (and double-loads once the real
   * selection lands) before `ScopeStore.ensureKitchenScopeLoaded()`'s own request — started by
   * the shell on navigation — has actually resolved. */
  protected readonly dashboard = safeHttpResource<KitchenDashboard>(() => {
    if (!this.scopeStore.kitchenScopeLoaded()) return undefined;
    const kitchenId = this.scopeStore.selectedKitchenId();
    return kitchenId ? `/api/kitchen-dashboard?kitchenId=${kitchenId}` : '/api/kitchen-dashboard';
  });

  /** M9 F10/R11: `.value()` throws in the error state. */
  protected readonly dashboardError = computed(() => {
    const error = this.dashboard.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ أثناء تحميل اللوحة.';
  });

  constructor() {
    useResolvedNames(
      computed(() => (this.dashboard.hasValue() ? [...new Set(this.dashboard.value().expiredRawMaterials.map((r) => r.productId))] : [])),
      'product',
    );
  }

  /** M9 F8/R13: the route's own `canMatch` only requires `Dashboard.View` — a caller without the
   * separate `Kitchen.Stock.View` this endpoint itself requires (`GetMealBatchesQuery`) would
   * otherwise 403 here and see a permanently-empty "meals on hand" panel. */
  protected readonly hasStockView = computed(() => this.permissions.has(KitchenPermissions.Stock.View));

  protected readonly mealsOnHand = safeHttpResource<MealBatchPage>(() => {
    if (!this.scopeStore.kitchenScopeLoaded() || !this.hasStockView()) return undefined;
    const kitchenId = this.scopeStore.selectedKitchenId();
    const params = new URLSearchParams({ onlyAvailable: 'true', page: '0', pageSize: '10' });
    if (kitchenId) params.set('kitchenId', kitchenId);
    return `/api/meal-batches?${params.toString()}`;
  });

  protected readonly mealsOnHandItems = computed(() => (this.mealsOnHand.hasValue() ? this.mealsOnHand.value().items : []));

  protected readonly today = longDateCairo(true);
  private readonly has = (p: string) => this.permissions.has(p);
  private tabOpen(pageId: string, tabId: string): boolean {
    const t = IA_PAGES.find((p) => p.id === pageId)?.tabs.find((x) => x.id === tabId);
    return !!t && tabAllowed(t, this.has);
  }
  protected readonly kitchenName = computed(() => {
    const id = this.scopeStore.selectedKitchenId();
    return id ? (this.referenceStore.kitchens().get(id)?.nameAr ?? '') : 'كل مطابخك';
  });
  protected readonly newPlan = computed(() => this.has(KitchenPermissions.Plans.Create) && this.tabOpen('kprod', 'plans'));

  /** «ما يلزم الآن»: each non-zero dashboard count, linking to the tab that handles it. */
  protected readonly todo = computed<AttentionItem[]>(() => {
    const d = this.dashboard.hasValue() ? this.dashboard.value() : null;
    if (!d) return [];
    const rows: (AttentionItem & { count: number; page: string; tab: string })[] = [
      { id: 'deliveries', count: d.pendingDeliveries, icon: 'truck', title: 'استلامات من المخزن بانتظار التأكيد', meta: 'مواد صُرفت للمطبخ ولم تُستلم بعد', tag: 'استلام', tagTone: 'info', page: 'kmat', tab: 'deliveries' },
      { id: 'expiring', count: d.mealsExpiringSoon, icon: 'clock', title: 'وجبات قاربت على الانتهاء', meta: 'اصرفها أولًا', tag: 'قريبة الانتهاء', tagTone: 'warning', page: 'kmeals', tab: 'batches' },
      { id: 'expired', count: d.expiredMealsNotWrittenOff, icon: 'alertCircle', title: 'وجبات منتهية غير مُتلَفة', meta: 'سجّل الهدر', tag: 'منتهية', tagTone: 'danger', page: 'kmeals', tab: 'waste' },
      { id: 'requests', count: d.openRequests, icon: 'clipboard', title: 'طلبات مواد مفتوحة', meta: 'لم تُصرف بالكامل بعد', tag: 'طلب مواد', tagTone: 'accent', page: 'kmat', tab: 'requests' },
      { id: 'raw', count: d.expiredRawMaterialLots, icon: 'alertCircle', title: 'دفعات مواد خام منتهية', meta: 'في مخزون المطبخ', tag: 'مواد منتهية', tagTone: 'danger', page: 'kmat', tab: 'write-offs' },
    ];
    // KXW-3 (FR-017): the two extras counts (absent before KX — read as 0) open their segment of «المواد الإضافية»
    const extraRows: (AttentionItem & { count: number; page: string; tab: string; segment: string })[] = [
      { id: 'extras-pending', count: d.extrasPendingApproval ?? 0, icon: 'clock', title: 'مواد إضافية بانتظار الاعتماد', meta: 'يعتمدها المدير المالي', tag: 'مادة إضافية', tagTone: 'warning', page: 'kprod', tab: 'extras', segment: 'PendingApproval' },
      { id: 'extras-cancelled', count: d.extrasPurchaseCancelled ?? 0, icon: 'alertCircle', title: 'مواد إضافية أُلغي شراؤها', meta: 'خفّض الكمية أو ألغِ المادة', tag: 'تحتاج إجراء', tagTone: 'danger', page: 'kprod', tab: 'extras', segment: 'needsAction' },
    ];
    const counted = rows
      .filter((r) => r.count > 0)
      .map((r) => {
        const open = this.tabOpen(r.page, r.tab);
        const page = IA_PAGES.find((p) => p.id === r.page)!;
        return { ...r, title: `${number(r.count)} ${r.title}`, link: open ? page.path : null, linkQuery: open ? { tab: r.tab } : null, linkLabel: 'فتح' };
      });
    const extrasOpen = this.tabOpen('kprod', 'extras');
    const extras = extraRows
      .filter((r) => r.count > 0)
      .map((r) => ({ ...r, title: `${number(r.count)} ${r.title}`, link: extrasOpen ? '/kitchen/production' : null, linkQuery: extrasOpen ? { tab: 'extras', segment: r.segment } : null, linkLabel: 'فتح' }));
    // each approved extra whose purchase was cancelled, by its KXR number → its drawer
    const actions = (d.extrasNeedingAction ?? []).map((x) => ({
      id: `extra:${x.id}`,
      icon: 'alertCircle' as const,
      title: `${x.number} — ${enumLabel('extraSourceStatus', x.sourceStatus)}`,
      meta: `على أمر الإنتاج ${x.productionOrderNumber}`,
      tag: 'تحتاج إجراء',
      tagTone: 'danger' as const,
      link: extrasOpen ? '/kitchen/production' : null,
      linkQuery: extrasOpen ? { tab: 'extras', segment: 'needsAction', open: x.id } : null,
      linkLabel: 'فتح',
    }));
    return [...counted, ...extras, ...actions];
  });

  /** «مسار الإنتاج» — `GET /api/production-orders` of the header kitchen (only with `Kitchen.Production.View`). */
  protected readonly canPipeline = computed(() => this.has(KitchenPermissions.Production.View));
  protected readonly orders = safeHttpResource<readonly ProductionOrderSummary[]>(() => {
    if (!this.scopeStore.kitchenScopeLoaded() || !this.canPipeline()) return undefined;
    const kitchenId = this.scopeStore.selectedKitchenId();
    return kitchenId ? `/api/production-orders?kitchenId=${kitchenId}` : '/api/production-orders';
  });
  protected readonly pipeline = computed(() => {
    const all = this.orders.hasValue() ? this.orders.value() : [];
    const today = todayCairo();
    return PIPELINE.map((c) => {
      const items = all.filter((o) => c.statuses.includes(o.status) && (!c.producedToday || o.productionDate === today));
      return { ...c, count: items.length, items: items.slice(0, 3) };
    });
  });
  protected readonly readyTotal = computed(() => this.mealsOnHandItems().reduce((s, b) => s + b.remainingQty, 0));

  protected mealName(mealId: string): string {
    return this.referenceStore.meals().get(mealId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }
  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }
}
