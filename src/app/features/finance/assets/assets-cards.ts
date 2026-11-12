import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import type { AssetCategoryItem, AssetItem, AssetRegister } from '@data/finance/models/asset.model';
import type { FinanceEmployeeLookupItem } from '@data/finance/models/finance-lookup.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { totalCount } from '@util/server-paging';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsStatCard } from '@ui/stat-card/stat-card';
import { FinanceEmployeePicker } from '../shared/finance-employee-picker';
import { safeValue } from '../shared/finance-errors';
import { AssetDrawer } from './asset-drawer';
import { assetErrorMessage } from './asset-errors';
import { AssetWizard } from './asset-wizard';
import { R2_BASELINE } from '@data/finance/r2-baseline';
import { safeHttpResource } from '@util/safe-resource';

/** Cards shown at most (the «السجل» tab pages the whole register). */
const CARD_LIMIT = 200;

/**
 * R2W7 (G7-B «بطاقات حسب الفئة + درج تفاصيل», prototype v3 `assets`) — tab `fasset.assets`: the category tabs (`GET
 * /assets/categories`), the totals (`AssetRegister` totals — the whole filter), and a card per asset (`GET /assets?
 * fundId&categoryId&status&custodianId&search&page=0&pageSize=200`, `Finance.Assets.View`, the header fund — C2): name,
 * custodian, a bar of what is left of its value, book / cost, the monthly depreciation. A card opens the drawer
 * (`?open=`). «+ أصل» (Assets.Manage, `?new=1`; `&purchase=<id>` from an asset-purchase expense's «سجّل الأصل»).
 */
@Component({
  selector: 'app-assets-cards',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsStatCard, AssetDrawer, AssetWizard, FinanceEmployeePicker],
  templateUrl: './assets-cards.html',
  styleUrls: ['../shared/finance.scss', './assets.scss'],
})
export class AssetsCards {
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly drawer = drawerParam();
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly cardLimit = CARD_LIMIT;

  protected readonly canManage = computed(() =>
    this.permissions.has(FinancePermissions.Assets.Manage),
  );
  /** The employee lookup's gate — `Assets.Manage` too since R2-FIX-2 (A-6). */
  protected readonly canFilterCustodian = computed(
    () =>
      (R2_BASELINE.a6EmployeeLookupForAccountant &&
        this.permissions.has(FinancePermissions.Assets.Manage)) ||
      this.permissions.hasAny([
        FinancePermissions.Funds.AssignAccess,
        FinancePermissions.Accounts.Manage,
      ]),
  );

  protected readonly categoryId = signal<string | null>(null);
  protected readonly status = signal<string | null>('Active');
  protected readonly custodianId = signal<string | null>(null);
  protected readonly custodianLabel = signal<string | null>(null);
  protected readonly searchText = signal('');
  private readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...enumOptions('assetStatus')];

  private readonly categories = safeHttpResource<readonly AssetCategoryItem[]>(() => ({ url: '/api/finance/assets/categories', params: { includeInactive: true } }));
  protected readonly categoryTabs = computed(() => [{ id: null as string | null, label: 'الكل' }, ...(safeValue(this.categories) ?? []).filter((c) => c.isActive).map((c) => ({ id: c.id as string | null, label: c.nameAr }))]);

  protected readonly register = safeHttpResource<AssetRegister>(() => {
    if (!this.fundScope.ready()) return undefined;
    const params: Record<string, string> = { page: '0', pageSize: String(CARD_LIMIT) };
    const fundId = this.fundScope.fundIdParam();
    if (fundId) params['fundId'] = fundId;
    if (this.categoryId()) params['categoryId'] = this.categoryId()!;
    if (this.status()) params['status'] = this.status()!;
    if (this.custodianId()) params['custodianId'] = this.custodianId()!;
    if (this.search()) params['search'] = this.search();
    return { url: '/api/finance/assets', params };
  });
  protected readonly reg = computed(() => safeValue(this.register) ?? null);
  protected readonly items = computed(() => this.reg()?.items ?? []);
  protected readonly total = computed(() => totalCount(this.register.headers(), this.items().length));
  protected readonly listError = computed(() => {
    const e = this.register.error();
    return e ? assetErrorMessage(e, this.errorDisplay) : null;
  });

  protected readonly wizardOpen = signal(false);
  protected readonly purchaseId = signal<string | null>(null);

  constructor() {
    const purchase = this.route.snapshot.queryParamMap.get('purchase');
    openOnNewParam(
      () => this.canManage(),
      () => true,
      () => {
        this.purchaseId.set(purchase);
        this.wizardOpen.set(true);
      },
      ['purchase'],
    );
  }

  protected openWizard(): void {
    this.drawer.close();
    this.purchaseId.set(null);
    this.wizardOpen.set(true);
  }

  protected closeWizard(): void {
    this.wizardOpen.set(false);
    this.purchaseId.set(null);
  }

  protected onSaved(id: string): void {
    this.closeWizard();
    this.register.reload();
    this.drawer.open(id);
  }

  protected onSearch(value: string | null): void {
    this.searchText.set(value ?? '');
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.search.set(this.searchText().trim()), 300);
  }

  protected setCustodian(row: FinanceEmployeeLookupItem | null): void {
    this.custodianId.set(row?.id ?? null);
    this.custodianLabel.set(row ? `${row.fullNameAr} — ${row.employeeNumber}` : null);
  }

  protected left(a: AssetItem): number {
    return a.cost > 0 ? Math.max(0, Math.min(100, (a.bookValue / a.cost) * 100)) : 0;
  }

  protected goRegister(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { tab: 'register' }, queryParamsHandling: 'merge' });
  }
}
