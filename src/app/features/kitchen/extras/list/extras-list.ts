import { HttpParams } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { money, number } from '@core/format/format';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { EXTRA_STATUS_TONE, hasMoney, type ExtraListStatus, type ProductionExtraSummary } from '@data/kitchen/models/production-extra.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { enumLabel } from '@util/enum-labels';
import { PagingQuery } from '@core/paging/paging-query';
import { totalCount } from '@util/server-paging';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { AmsTabs, type TabItem } from '@ui/tabs/tabs';
import { KitExtraDrawer } from '../drawer/kit-extra-drawer';
import { KitExtraForm } from '../form/kit-extra-form';
import { safeHttpResource } from '@util/safe-resource';

/** The three segments (W2: «تحتاج إجراء» is the server's `needsAction`, the badge's own predicate). */
export const EXTRA_SEGMENTS: readonly { readonly id: ExtraListStatus; readonly label: string }[] = [
  { id: 'PendingApproval', label: 'بانتظار الاعتماد' },
  { id: 'needsAction', label: 'تحتاج إجراء' },
  { id: 'all', label: 'الكل' },
];

/** KXW-6 (P1): only «تحتاج إجراء» carries a count — `xtrAct` is the very predicate that segment lists (KXF-5). The
 * pending count (`xtrPend`) is what the caller may approve and leaves out their own requests, while «بانتظار الاعتماد»
 * lists every pending extra in scope, so it would mislead every role there; it stays on the nav badge and Home. */
export function extraSegmentCount(id: ExtraListStatus, needsActionCount: number | null): number | null {
  return id === 'needsAction' ? needsActionCount : null;
}

/** The list's query: the segment, the optional filters and the server page (0-based, X-Total-Count). */
export function extrasListParams(
  status: ExtraListStatus,
  filters: { readonly kitchenId: string; readonly mealId: string; readonly from: string; readonly to: string },
  paging: Readonly<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = { status, ...paging };
  if (filters.kitchenId) out['kitchenId'] = filters.kitchenId;
  if (filters.mealId) out['mealId'] = filters.mealId;
  if (filters.from) out['from'] = filters.from;
  if (filters.to) out['to'] = filters.to;
  return out;
}

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'meal', label: 'الوجبة' },
  { key: 'product', label: 'المادة' },
  { key: 'quantity', label: 'الكمية', numeric: true },
  { key: 'reason', label: 'السبب' },
  { key: 'value', label: 'القيمة', numeric: true },
  { key: 'charge', label: 'على حساب' },
  { key: 'requester', label: 'طلبها' },
  { key: 'status', label: 'الحالة' },
];

/**
 * KXW-3 (FR-017, W-D1) — «المواد الإضافية», the `extras` tab of «الإنتاج» (scope null: no header kitchen — the
 * FinanceManager approves org-wide with no KitchenStaff row and no kitchen picker). Segments «بانتظار الاعتماد» /
 * «تحتاج إجراء» (server `needsAction`, = `badge.needsAction`, W2) / «الكل»; the kitchen and meal filters only where the
 * caller can read those lists (R2), dates always. The requester column is `requestedByNameAr` (W9). `?open=` opens the
 * extra's drawer (W-D3); `?new=1&order=|plan=` hosts the one request form (W3: the tab header action and deep links).
 */
@Component({
  selector: 'app-extras-list-page',
  imports: [AmsCard, AmsEmpty, AmsDateRange, AmsField, AmsPagedTable, AmsPill, AmsCellTemplateDirective, AmsTabs, KitExtraDrawer, KitExtraForm],
  templateUrl: './extras-list.html',
  styleUrl: './extras-list.scss',
})
export class ExtrasListPage {
  protected readonly permissions = inject(PermissionService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly scopeStore = inject(ScopeStore);
  private readonly badges = inject(NavBadgeService);
  private readonly route = inject(ActivatedRoute);
  protected readonly drawer = drawerParam();
  protected readonly columns = COLUMNS;
  protected readonly enumLabel = enumLabel;
  protected readonly statusTone = (row: ProductionExtraSummary) => EXTRA_STATUS_TONE[row.status];

  /** `?segment=` (the dashboard and Home links) picks the starting segment; «بانتظار الاعتماد» otherwise. */
  protected readonly segment = signal<string>(
    EXTRA_SEGMENTS.some((x) => x.id === inject(ActivatedRoute).snapshot.queryParamMap.get('segment'))
      ? inject(ActivatedRoute).snapshot.queryParamMap.get('segment')!
      : 'PendingApproval',
  );
  protected readonly segments = computed<readonly TabItem[]>(() =>
    EXTRA_SEGMENTS.map((s) => ({ id: s.id, label: s.label, count: extraSegmentCount(s.id, this.badges.count('xtrAct')) })),
  );
  protected readonly kitchenId = signal('');
  protected readonly mealId = signal('');
  protected readonly from = signal('');
  protected readonly to = signal('');

  /** R2: the whole kitchens list with `Kitchen.Kitchens.View`, else the caller's own staffed kitchens; none → hidden. */
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() => {
    if (this.permissions.has(KitchenPermissions.Kitchens.View)) {
      return [...this.referenceStore.kitchens().values()].map((k) => ({ value: k.id, label: k.nameAr }));
    }
    return this.scopeStore.kitchenScope().kitchens.map((k) => ({ value: k.id, label: k.nameAr }));
  });
  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    this.permissions.has(KitchenPermissions.Meals.View)
      ? [...this.referenceStore.meals().values()].map((m) => ({ value: m.id, label: m.nameAr }))
      : [],
  );

  protected readonly paging = new PagingQuery(() => [this.segment(), this.kitchenId(), this.mealId(), this.from(), this.to()].join('|'), { total: (): number => this.total() });
  protected readonly extras = safeHttpResource<readonly ProductionExtraSummary[]>(() => ({
    url: '/api/kitchen/extras',
    params: new HttpParams({
      fromObject: extrasListParams(this.segment() as ExtraListStatus, { kitchenId: this.kitchenId(), mealId: this.mealId(), from: this.from(), to: this.to() }, this.paging.params()),
    }),
  }));
  protected readonly items = computed(() => this.extras.value() ?? []);
  protected readonly total = computed(() => totalCount(this.extras.headers(), this.items().length));

  // W3: the tab's header action / a deep link — `?new=1&order=<id>` or `&plan=<id>`
  protected readonly formOpen = signal(false);
  protected readonly formOrderId = signal<string | null>(null);
  protected readonly formPlanId = signal<string | null>(null);

  constructor() {
    openOnNewParam(
      () => this.permissions.has(KitchenPermissions.Extras.Create),
      () => true,
      () => {
        const q = this.route.snapshot.queryParamMap;
        this.formOrderId.set(q.get('order'));
        this.formPlanId.set(q.get('plan'));
        this.formOpen.set(true);
      },
      ['order', 'plan'],
    );
  }

  protected readonly rowId = (row: ProductionExtraSummary) => row.id;
  protected readonly cellText = (row: ProductionExtraSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'kitchen':
        return row.kitchenNameAr;
      case 'meal':
        return row.mealNameAr;
      case 'product':
        return row.productNameAr;
      case 'quantity':
        return `${number(row.quantity)}${row.unitNameAr ? ` ${row.unitNameAr}` : ''}`;
      case 'reason':
        return enumLabel('extraReason', row.reasonCategory);
      case 'value':
        return hasMoney(row.estimatedValue) ? money(row.estimatedValue) : '—';
      case 'charge':
        return enumLabel('extraCharge', row.charge);
      case 'requester':
        return row.requestedByNameAr ?? '—';
      default:
        return '';
    }
  };

  protected onSaved(): void {
    this.extras.reload();
  }

  protected onCreated(id: string): void {
    this.formOpen.set(false);
    this.extras.reload();
    this.drawer.open(id);
  }
}
