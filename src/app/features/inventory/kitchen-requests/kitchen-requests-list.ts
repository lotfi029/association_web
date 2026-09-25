import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { OpenKitchenRequestPage } from '@data/inventory/models/kitchen-request.model';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';

/** M5 — `/inventory/kitchen-requests` (prototype `dKreq`). Inventory's own read-only view of
 * Kitchen's open material requests (K4) — the set a Storekeeper picks one from to issue against.
 * Creating/submitting a request is Kitchen's own screen (M6). "صرف من هذا الطلب" navigates to
 * `kitchen-issues` with `?fromRequestId=<id>`, which pre-selects the request on that screen's own
 * create form — a plain query param, not `drawerParam()`, since this list has no drawer of its own
 * (a request is read-only from here).
 */
@Component({
  selector: 'app-kitchen-requests-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill],
  templateUrl: './kitchen-requests-list.html',
  styleUrl: './kitchen-requests-list.scss',
})
export class KitchenRequestsListPage {
  private readonly router = inject(Router);
  private readonly navBadge = inject(NavBadgeService);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly docStatusPill = docStatusPill;

  protected readonly kitchenId = signal('');

  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المطابخ' },
    ...[...this.referenceStore.activeKitchens().values()].map((k) => ({ value: k.id, label: k.nameAr })),
  ]);

  protected readonly requests = httpResource<OpenKitchenRequestPage>(() => {
    const params = new URLSearchParams({ page: '0', pageSize: '50' });
    if (this.kitchenId()) params.set('kitchenId', this.kitchenId());
    return `/api/inventory/kitchen-requests?${params.toString()}`;
  });

  protected readonly items = computed(() => this.requests.value()?.items ?? []);

  /** Sidebar 'openReq' badge — the endpoint's own `OpenKitchenRequestPage` shape already means
   * every row here is open by definition, so this is a raw count, not a status filter; only
   * reported while the "كل المطابخ" (unfiltered) view is active, so a single-kitchen filter never
   * overwrites the sidebar's own global count with a subset. */
  constructor() {
    effect(() => {
      if (this.kitchenId() === '') this.navBadge.setCount('openReq', this.requests.value()?.totalCount ?? 0);
    });
  }

  protected onKitchenChange(value: string): void {
    this.kitchenId.set(value);
  }

  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? productId;
  }

  protected kitchenName(kitchenId: string): string {
    return this.referenceStore.kitchens().get(kitchenId)?.nameAr ?? '—';
  }

  protected issueFromRequest(requestId: string): void {
    void this.router.navigate(['/inventory/kitchen-issues'], { queryParams: { fromRequestId: requestId } });
  }
}
