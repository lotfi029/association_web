import { Component, computed, effect, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, firstValueFrom, map } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ActiveSeasonStore } from '@data/reference/active-season.store';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ScopeStore } from '@data/reference/scope.store';
import { NAV_MODULES, NavModuleConfig } from '@layout/nav.config';
import { AmsHeader } from '@ui/header/header';
import { AmsSidebar, SidebarModule, SidebarNavItem, SidebarNavSection } from '@ui/sidebar/sidebar';
import { AmsToast } from '@ui/toast/toast';
import { roleLabel } from '@util/enum-labels';

const COLLAPSE_KEY = 'ams.sidebar.collapsed';
const THEME_KEY = 'ams.theme';
/** W8: the `/finance` screens without a fund filter (see `showFundScope`). */
const FUND_SCOPE_HIDDEN = ['/finance/dashboard', '/finance/funds', '/finance/categories', '/finance/settings'] as const;

/**
 * The composed app shell (G4): sidebar (256px, 68px collapsed, state in `localStorage`), header
 * with breadcrumb + theme switch, `router-outlet` for the active feature.
 *
 * M0 rewrite: navigation now reads from `layout/nav.config.ts`'s `NAV_MODULES` (the prototype's
 * own `MODS`, ported word-for-word) instead of a hardcoded HR-only flat list — a module button
 * shows in the switcher only if at least one of its nav items passes `PermissionService.has()`
 * (mirroring the prototype's own `modVisible`), and the active module's sections render exactly
 * like the old hardcoded list used to, just sourced from config. `/`'s own redirect target moved to
 * `app.routes.ts` (`rootRedirectTarget()`), which walks this same `NAV_MODULES` list.
 *
 * The header's two scope `<select>`s (warehouse under `/inventory`, kitchen under `/kitchen`) are
 * the one place this component is allowed to import `data` (the ESLint carve-out is
 * `layout -> data/reference` only) — everything else here stays presentational-plus-permission-
 * filtering, same as before M0.
 */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, AmsSidebar, AmsHeader, AmsToast],
  template: `
    <div class="app-shell">
      <ams-sidebar
        [collapsed]="collapsed()"
        [sections]="navSections()"
        [modules]="visibleModules()"
        [activeModuleId]="activeModuleId()"
        [userName]="permissionService.displayName()"
        [userRole]="primaryRole()"
        (collapseToggled)="toggleCollapse()"
        (moduleSwitched)="onModuleSwitched($event)"
      />
      <div class="app-shell__main">
        <ams-header
          [moduleLabel]="activeModule().label"
          [crumb]="activeItemLabel()"
          [themeLabel]="theme() === 'dark' ? 'فاتح' : 'داكن'"
          (collapseToggled)="toggleCollapse()"
          (themeToggled)="toggleTheme()"
        >
          @if (showWarehouseScope()) {
            @if (scopeStore.warehouseScopeError()) {
              <button
                type="button"
                amsHeaderScope
                class="app-shell__scope-retry"
                (click)="scopeStore.ensureWarehouseScopeLoaded()"
              >
                تعذّر تحميل النطاق — إعادة المحاولة
              </button>
            } @else {
              <label amsHeaderScope class="app-shell__scope" for="app-shell-warehouse-scope">
                المخزن
                <select id="app-shell-warehouse-scope" (change)="onWarehouseScopeChange($event)">
                  @if (scopeStore.warehouseScope().hasAll) {
                    <option value="all" [selected]="scopeStore.selectedWarehouseId() === null">كل المخازن</option>
                  }
                  @for (warehouse of scopeStore.warehouseScope().warehouses; track warehouse.id) {
                    <option [value]="warehouse.id" [selected]="warehouse.id === scopeStore.selectedWarehouseId()">
                      {{ warehouse.nameAr }}
                    </option>
                  }
                </select>
              </label>
            }
          }
          @if (showKitchenScope()) {
            @if (scopeStore.kitchenScopeError()) {
              <button
                type="button"
                amsHeaderScope
                class="app-shell__scope-retry"
                (click)="scopeStore.ensureKitchenScopeLoaded()"
              >
                تعذّر تحميل النطاق — إعادة المحاولة
              </button>
            } @else {
              <label amsHeaderScope class="app-shell__scope" for="app-shell-kitchen-scope">
                المطبخ
                <select id="app-shell-kitchen-scope" (change)="onKitchenScopeChange($event)">
                  @if (scopeStore.kitchenScope().hasAll) {
                    <option value="all" [selected]="scopeStore.selectedKitchenId() === null">كل المطابخ</option>
                  }
                  @for (kitchen of scopeStore.kitchenScope().kitchens; track kitchen.id) {
                    <option [value]="kitchen.id" [selected]="kitchen.id === scopeStore.selectedKitchenId()">
                      {{ kitchen.nameAr }}
                    </option>
                  }
                </select>
              </label>
              <!-- W6 (SE-W W1): the header kitchen's active season, next to the selector -->
              @if (activeSeasons.selected(); as season) {
                <span amsHeaderScope class="app-shell__season" data-testid="active-season">الموسم: {{ season.nameAr }}</span>
              } @else if (activeSeasons.selected() === null) {
                <span amsHeaderScope class="app-shell__season app-shell__season--none" data-testid="active-season">لا يوجد موسم نشط</span>
              }
            }
          }
          @if (showFundScope()) {
            @if (fundScope.error()) {
              <button type="button" amsHeaderScope class="app-shell__scope-retry" (click)="fundScope.reload()">
                تعذّر تحميل النطاق — إعادة المحاولة
              </button>
            } @else {
              <label amsHeaderScope class="app-shell__scope" for="app-shell-fund-scope">
                الصندوق
                <select id="app-shell-fund-scope" (change)="onFundScopeChange($event)">
                  @if (fundScope.hasAll()) {
                    <option value="all" [selected]="fundScope.selectedFundId() === null">كل الصناديق</option>
                  }
                  @for (fund of fundScope.funds(); track fund.id) {
                    <option [value]="fund.id" [selected]="fund.id === fundScope.selectedFundId()">{{ fund.nameAr }}</option>
                  }
                </select>
              </label>
            }
          }
          <button type="button" class="app-shell__signout" (click)="signOut()">تسجيل الخروج</button>
        </ams-header>
        <main class="app-shell__content">
          <router-outlet />
        </main>
      </div>
    </div>
    <ams-toast />
  `,
  styleUrl: './shell.scss',
})
export class Shell {
  protected readonly permissionService = inject(PermissionService);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly activeSeasons = inject(ActiveSeasonStore);
  protected readonly fundScope = inject(FundScopeStore);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly navBadgeService = inject(NavBadgeService);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly collapsed = signal(readBoolean(COLLAPSE_KEY));
  protected readonly theme = signal(readTheme());

  protected readonly primaryRole = computed(() => {
    // KS-W1 (D8): the token carries the role's Latin name — show it in Arabic.
    const role = this.permissionService.roles()[0];
    return role ? roleLabel(role) : '';
  });

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  private readonly visibleModuleConfigs = computed<readonly NavModuleConfig[]>(() =>
    NAV_MODULES.filter((module) =>
      module.sections.some((section) => section.items.some((item) => this.permissionService.has(item.permission))),
    ),
  );

  protected readonly visibleModules = computed<readonly SidebarModule[]>(() =>
    this.visibleModuleConfigs().map((module) => ({
      id: module.id,
      label: module.label,
      shortLabel: module.shortLabel,
      icon: module.icon,
    })),
  );

  /** Which module owns the current URL, matched by the longest item-path prefix — falls back to
   * the first visible module for a URL outside every module (`/design-system`). Mirrors the
   * prototype's own `curMod()`, just derived from the real route instead of client-side state. */
  protected readonly activeModuleId = computed(() => {
    const match = this.matchNavItem();
    return match?.moduleId ?? this.visibleModuleConfigs()[0]?.id ?? NAV_MODULES[0].id;
  });

  protected readonly activeModule = computed<NavModuleConfig>(
    () => NAV_MODULES.find((module) => module.id === this.activeModuleId()) ?? NAV_MODULES[0],
  );

  protected readonly activeItemLabel = computed(() => this.matchNavItem()?.label ?? '');

  protected readonly navSections = computed<readonly SidebarNavSection[]>(() => {
    const sections: SidebarNavSection[] = [];
    for (const section of this.activeModule().sections) {
      const items: SidebarNavItem[] = [];
      for (const item of section.items) {
        if (!this.permissionService.has(item.permission)) continue;
        const badge = item.badgeKey ? this.navBadgeService.count(item.badgeKey) : null;
        items.push({ id: item.id, path: item.path, label: item.label, icon: item.icon, badge: badge ?? undefined });
      }
      if (items.length > 0) sections.push({ caption: section.caption, items });
    }
    return sections;
  });

  /** M9 F2/R2: `/inventory/dashboard` calls `GET /api/inventory/dashboard`, which — unlike every
   * other Inventory endpoint — takes no `warehouseId` at all (it's an org-wide summary, not scoped
   * per warehouse), so showing a selector that filters nothing there would be actively misleading. */
  protected readonly showWarehouseScope = computed(() => this.currentUrl().startsWith('/inventory') && !this.currentUrl().startsWith('/inventory/dashboard'));
  protected readonly showKitchenScope = computed(() => this.currentUrl().startsWith('/kitchen'));
  /** W8 (prototype `fundScopeBox`): under `/finance`, for a `Finance.Funds.View` holder — except the screens whose API
   * takes no `fundId` (same reasoning as the Inventory dashboard above): the dashboard (already over the caller's whole
   * scope), the funds and categories lists (not fund-scoped) and the settings. W9–W11 add their own exclusions. */
  protected readonly showFundScope = computed(() => {
    const url = this.currentUrl();
    if (!url.startsWith('/finance/') || !this.fundScope.canRead()) return false;
    return !FUND_SCOPE_HIDDEN.some((path) => url === path || url.startsWith(`${path}/`) || url.startsWith(`${path}?`));
  });

  constructor() {
    // `ensure*Loaded()` is idempotent (a no-op once loaded, until explicitly invalidated), so
    // re-running this on every relevant signal change is cheap — it only actually fires the HTTP
    // call the first time a scoped route becomes active in this session.
    effect(() => {
      if (this.showWarehouseScope()) this.scopeStore.ensureWarehouseScopeLoaded();
      if (this.showKitchenScope()) this.scopeStore.ensureKitchenScopeLoaded();
      if (this.showFundScope()) this.fundScope.ensureLoaded();
    });
  }

  /** The longest-matching nav item for the current URL, across every module (not just the active
   * one) — used both to resolve which module is active and to label the breadcrumb. */
  private matchNavItem(): { readonly moduleId: string; readonly label: string; readonly length: number } | null {
    const url = this.currentUrl();
    let best: { moduleId: string; label: string; length: number } | null = null;
    for (const module of NAV_MODULES) {
      for (const section of module.sections) {
        for (const item of section.items) {
          const matches = url === item.path || url.startsWith(`${item.path}/`) || url.startsWith(`${item.path}?`);
          if (matches && (!best || item.path.length > best.length)) {
            best = { moduleId: module.id, label: item.label, length: item.path.length };
          }
        }
      }
    }
    return best;
  }

  protected onModuleSwitched(moduleId: string): void {
    const module = NAV_MODULES.find((candidate) => candidate.id === moduleId);
    if (!module) return;
    for (const section of module.sections) {
      for (const item of section.items) {
        if (this.permissionService.has(item.permission)) {
          this.router.navigateByUrl(item.path);
          return;
        }
      }
    }
  }

  protected onWarehouseScopeChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.scopeStore.selectWarehouse(value === 'all' ? null : value);
  }

  protected onKitchenScopeChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.scopeStore.selectKitchen(value === 'all' ? null : value);
  }

  protected onFundScopeChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.fundScope.select(value === 'all' ? null : value);
  }

  protected toggleCollapse(): void {
    this.collapsed.update((value) => !value);
    writeBoolean(COLLAPSE_KEY, this.collapsed());
  }

  protected toggleTheme(): void {
    const next = this.theme() === 'dark' ? 'light' : 'dark';
    this.theme.set(next);
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // theme just won't persist across reloads — not fatal
    }
  }

  /** M9 F3/R4: `AuthService` lives in `core`, which the boundary rule forbids from importing
   * `ScopeStore`/`ReferenceStore` (`data`) — so the reset happens here, the one `layout` call site
   * that already reaches both, right after the server-side revoke and before the next employee
   * could possibly sign in on this same tab. */
  protected async signOut(): Promise<void> {
    await firstValueFrom(this.authService.revoke());
    this.scopeStore.reset();
    this.referenceStore.invalidateAll();
    this.navBadgeService.reset();
    await this.router.navigateByUrl('/login');
  }
}

function readBoolean(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeBoolean(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // ignore
  }
}

function readTheme(): 'light' | 'dark' {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark') {
      document.documentElement.setAttribute('data-theme', stored);
      return stored;
    }
  } catch {
    // fall through to system preference
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
