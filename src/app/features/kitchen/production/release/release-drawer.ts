import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { KitchenStoresApiService } from '@data/inventory/kitchen-stores-api.service';
import { StockApiService } from '@data/inventory/stock-api.service';
import { KitchenPlanIndex } from '@data/kitchen/kitchen-plan-index';
import type { ProductionPlanDetail, ProductionPlanRequirementItem } from '@data/kitchen/models/production-plan.model';
import { ProductionPlansApiService } from '@data/kitchen/production-plans-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { docStatusPill } from '@ui/status-flow/status-flow';

interface ReleasablePlan {
  readonly plan: ProductionPlanDetail;
  /** The shortfall the release will request (the requirements' `shortfallQty > 0`); null while loading. */
  readonly shortfall: readonly ProductionPlanRequirementItem[] | null;
}

/**
 * W3 (KW-W W3, prototype v3.5 `rel` drawer) — «من خطة إنتاج»: the kitchen's plans a release can still act on
 * (Approved, or Draft with lines, with a line that has no live order), each with its meals and the shortfall the
 * release will request (`GET /api/production-plans/{id}/requirements`, `shortfallQty > 0` — the API computes
 * in-transit at release time, so this is the requirement-side estimate), or «لا عجز — ستكون الأوامر «جاهز للإنتاج»
 * مباشرة». «تحويل إلى أوامر إنتاج» (or «اعتماد وتحويل إلى أوامر إنتاج» for a Draft) calls `POST /{id}/release`
 * (`Kitchen.Plans.Approve`); the toast names the order count and the request (or purchase order).
 */
@Component({
  selector: 'app-release-drawer',
  imports: [AmsButton, AmsDrawer],
  template: `
    <ams-drawer [open]="open()" title="من خطة إنتاج" [tabs]="[]" (closed)="closed.emit()">
      <p class="note">
        «تحويل إلى أوامر إنتاج»: يُنشئ أمر إنتاج لكل وجبة في الخطة، ويحسب العجز (الاحتياج − مخزون المطبخ − ما في الطريق) ويُرسل به
        طلب مواد إلى المخزن مباشرة. الأوامر «بانتظار المواد» حتى يُستلم الطلب بالكامل.
      </p>
      @if (loading()) {
        <div class="drawer-loading">جارٍ التحميل…</div>
      } @else if (loadError(); as msg) {
        <p class="inline-error">{{ msg }}</p>
      } @else {
        @for (row of rows(); track row.plan.id) {
          <section class="plan">
            <div class="plan__head">
              <b>{{ row.plan.number }} · {{ formatDateOnly(row.plan.planDate) }}</b>
              <span class="pill-inline">{{ docStatusPill(row.plan.status).label }}</span>
            </div>
            <div class="plan__meals">
              @for (line of row.plan.lines; track line.id) {
                <span>{{ mealName(line.mealId) }} × {{ line.plannedServings }} حصة</span>
              }
            </div>
            @if (row.shortfall === null) {
              <p class="hint">جارٍ حساب العجز…</p>
            } @else if (row.shortfall.length > 0) {
              <table class="lines">
                <thead>
                  <tr>
                    <th>الصنف</th>
                    <th class="num">العجز</th>
                    @if (storeOf(row.plan.kitchenId); as store) {
                      <th class="num">يُطلب من مخزن المطبخ الآن</th>
                      <th class="num">يُشترى (أمر شراء)</th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (s of row.shortfall; track s.productId) {
                    <tr>
                      <td>{{ productName(s.productId) }}</td>
                      <td class="num">{{ number(s.shortfallQty) }}</td>
                      @if (storeOf(row.plan.kitchenId); as store) {
                        <td class="num">{{ number(split(store, s).request) }}</td>
                        <td class="num" [class.buy]="split(store, s).buy > 0">{{ number(split(store, s).buy) }}</td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
              @if (storeOf(row.plan.kitchenId)) {
                <p class="hint">تقدير من رصيد مخزن المطبخ الآن؛ الخادم يحسب القسمة عند التحويل (ما في الطريق والمحجوز). الأسعار تظهر على أمر الشراء بعد إنشائه.</p>
              }
            } @else {
              <p class="note note--ok">لا عجز — ستكون الأوامر «جاهز للإنتاج» مباشرة.</p>
            }
            @if (scopeStore.canOperateKitchen(row.plan.kitchenId)) {
              <ams-button variant="primary" size="sm" [disabled]="releasingId() !== null" (click)="release(row.plan)">
                {{ row.plan.status === 'Draft' ? 'اعتماد وتحويل إلى أوامر إنتاج' : 'تحويل إلى أوامر إنتاج' }}
              </ams-button>
            }
            @if (errorFor() === row.plan.id && releaseError(); as msg) {
              <p class="inline-error">{{ msg }}</p>
            }
          </section>
        } @empty {
          <p class="empty">لا توجد خطط معتمدة بلا أوامر في هذا المطبخ.</p>
        }
      }
    </ams-drawer>
  `,
  styles: `
    .note {
      margin: 0 0 var(--s4);
      padding: var(--s3) var(--s4);
      border-radius: var(--r-input);
      background: var(--subsurface);
      font-size: 13px;
      line-height: 1.7;
      color: var(--text-2);
    }
    .note--ok {
      margin: var(--s3) 0;
      background: var(--success-bg, var(--subsurface));
      color: var(--success, var(--text-2));
    }
    .plan {
      padding: var(--s4) 0;
      border-top: 1px solid var(--border);
    }
    .plan__meals {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s2) var(--s4);
      margin: var(--s2) 0;
      font-size: 13px;
      color: var(--text-2);
    }
    .pill-inline {
      margin-inline-start: var(--s2);
      font-size: 12px;
      color: var(--text-2);
    }
    .lines {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
      margin: var(--s2) 0 var(--s3);
      th,
      td {
        padding: var(--s2) var(--s3);
        text-align: start;
        border-bottom: 1px solid var(--border);
      }
      .num {
        text-align: end;
      }
    }
    .buy {
      color: var(--danger);
      font-weight: 600;
    }
    .hint,
    .empty {
      color: var(--text-3);
      font-size: 13px;
    }
    .drawer-loading {
      padding: var(--s6) 0;
      text-align: center;
      color: var(--text-3);
    }
  `,
})
export class ReleaseDrawer {
  private readonly api = inject(ProductionPlansApiService);
  private readonly storesApi = inject(KitchenStoresApiService);
  private readonly stockApi = inject(StockApiService);
  private readonly planIndex = inject(KitchenPlanIndex);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly docStatusPill = docStatusPill;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly number = number;

  readonly open = input(false);
  /** The header's kitchen (null = every kitchen in scope). */
  readonly kitchenId = input<string | null>(null);
  readonly closed = output<void>();
  /** After a successful release — the list refreshes. */
  readonly released = output<void>();

  protected readonly loading = signal(false);
  protected readonly loadError = signal<string | null>(null);
  private readonly plans = signal<readonly ProductionPlanDetail[]>([]);
  private readonly shortfalls = signal<ReadonlyMap<string, readonly ProductionPlanRequirementItem[]>>(new Map());
  protected readonly releasingId = signal<string | null>(null);
  protected readonly errorFor = signal<string | null>(null);
  protected readonly releaseError = signal<string | null>(null);

  protected readonly rows = computed<readonly ReleasablePlan[]>(() =>
    KitchenPlanIndex.releasable(this.plans()).map((plan) => ({ plan, shortfall: this.shortfalls().get(plan.id) ?? null })),
  );

  constructor() {
    effect(() => {
      if (this.open()) void this.load(this.kitchenId());
    });
  }

  // ─── W6 (SE-W W3): the split — what the kitchen's store covers now vs what will be bought ─────────────
  /** kitchenId → its store's balance per product (null: no single active store, or no store read permission). */
  private readonly storeBalance = signal<ReadonlyMap<string, ReadonlyMap<string, number> | null>>(new Map());

  protected storeOf(kitchenId: string): ReadonlyMap<string, number> | null {
    return this.storeBalance().get(kitchenId) ?? null;
  }

  protected split(store: ReadonlyMap<string, number>, s: ProductionPlanRequirementItem): { request: number; buy: number } {
    const request = Math.min(s.shortfallQty, store.get(s.productId) ?? 0);
    return { request, buy: Math.max(0, Math.round((s.shortfallQty - request) * 1000) / 1000) };
  }

  private async loadStore(kitchenId: string): Promise<void> {
    if (this.storeBalance().has(kitchenId)) return;
    if (!this.permissions.has(KitchenPermissions.Store.View) && !this.permissions.has(InventoryPermissions.Stock.View)) return;
    let balance: Map<string, number> | null = null;
    try {
      const overview = await firstValueFrom(this.storesApi.overview(kitchenId));
      const stores = overview.stores.filter((st) => st.isActive);
      if (stores.length === 1) {
        // WEBF-3: the whole store, not its first 200 rows — otherwise the release suggests buying stock already held.
        const page = await this.stockApi.listAll(stores[0].warehouseId);
        balance = new Map();
        for (const r of page.items) balance.set(r.productId, (balance.get(r.productId) ?? 0) + r.quantity);
      }
    } catch {
      balance = null;
    }
    this.storeBalance.update((m) => new Map(m).set(kitchenId, balance));
  }

  protected mealName(id: string): string {
    return this.referenceStore.meals().get(id)?.nameAr ?? '—';
  }

  protected productName(id: string): string {
    return this.referenceStore.products().get(id)?.nameAr ?? '—';
  }

  private async load(kitchenId: string | null): Promise<void> {
    if (!this.permissions.has(KitchenPermissions.Plans.View)) return;
    this.loading.set(true);
    this.loadError.set(null);
    this.shortfalls.set(new Map());
    try {
      this.plans.set(await this.planIndex.load(kitchenId));
    } catch (error: unknown) {
      this.loadError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'تعذّر تحميل الخطط.');
      return;
    } finally {
      this.loading.set(false);
    }
    const releasable = KitchenPlanIndex.releasable(this.plans());
    this.storeBalance.set(new Map());
    for (const k of new Set(releasable.map((p) => p.kitchenId))) void this.loadStore(k);
    await Promise.all(
      releasable.map(async (plan) => {
        const items = await firstValueFrom(this.api.requirements(plan.id)).catch(() => [] as readonly ProductionPlanRequirementItem[]);
        const short = items.filter((i) => i.shortfallQty > 0);
        this.referenceStore.resolveProducts(short.map((s) => s.productId));
        const next = new Map(this.shortfalls());
        next.set(plan.id, short);
        this.shortfalls.set(next);
      }),
    );
  }

  protected async release(plan: ProductionPlanDetail): Promise<void> {
    this.releasingId.set(plan.id);
    this.errorFor.set(plan.id);
    this.releaseError.set(null);
    try {
      const result = await firstValueFrom(this.api.release(plan.id));
      const count = result.orderIds.length;
      // W5 (split release, SE-A2): a release can raise both a request (what the store holds) and a PO (the rest).
      const parts = [
        result.materialRequestNumber ? `طلب المواد ${result.materialRequestNumber} أُرسل للمخزن` : '',
        result.purchaseOrderId ? 'والنواقص بأمر شراء' : '',
      ].filter(Boolean);
      const tail = parts.length ? ` — ${parts.join('، ')}` : ' — لا عجز، الأوامر «جاهز للإنتاج»';
      this.toast.show(`أُنشئ ${count} أمر إنتاج من ${plan.number}${tail}.`, 'success');
      this.released.emit();
      void this.load(this.kitchenId());
    } catch (error: unknown) {
      this.releaseError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.releasingId.set(null);
    }
  }
}
