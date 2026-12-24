import { Component, computed, effect, ElementRef, inject, signal, viewChild, WritableSignal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationCancel, NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, firstValueFrom, map } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { IdleEnd, IdleService } from '@core/auth/idle.service';
import { writeSignOutNotice } from '@core/auth/sign-out-notice';
import { TokenStore } from '@core/auth/token-store';
import { IA_GROUPS, IA_HOME, IaPage, IaScope, pageAllowed, pageForPath, pageLink, resolveTab, tabAllowed } from '@core/nav/ia';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsDialog } from '@ui/dialog/dialog';
import { AMS_WINDOW_SIDEBAR } from '@ui/drawer/window-size';
import { AmsIcon } from '@ui/icon/icon';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { AmsToast } from '@ui/toast/toast';
import { roleLabel } from '@util/enum-labels';
import { readJson, writeJson } from '@util/safe-storage';
import { AppSidebar, clampSidebarWidth, MAX_PINS, mediaSignal, SidebarGroupLinks, SidebarPageLink } from './app-sidebar';
import { AppTopbar, BellItem } from './app-topbar';

/**
 * The composed app shell: the light teal frame - the sidebar (`app-sidebar`) and the top bar (`app-topbar`) - around
 * the routed page. Everything the chrome shows comes from the one IA table
 * (`core/nav/ia.ts`), filtered by the caller's permissions exactly like the pages themselves:
 * - a nav item shows when any of its tabs does (N3); its badge is the sum of its visible tabs' badge counts;
 * - «الرئيسية» carries the total, and the bell (D-3) lists each non-zero count with a link to its tab;
 * - the header scope (warehouse / kitchen / fund) is the current tab's, the same stores as before.
 *
 * `layout` may reach `data/reference` for the scope stores (the ESLint carve-out); nothing else here touches data.
 */
const COLLAPSED_KEY = 'ams.sidebar.collapsed';
/** DS: the expanded sidebar's width, set by dragging its edge. */
const WIDTH_KEY = 'ams.sidebar.width';
const PINS_KEY_PREFIX = 'ams.sidebar.pins.';
/** HR-REDESIGN (D4): at this width and below the bottom bar holds the modules and the menu lists one module's pages. */
const NARROW_QUERY = '(max-width: 900px)';
/** HR-REDESIGN: the bottom bar's module order (the owner's order), whatever the order of `IA_GROUPS`. */
const MODULE_BAR_ORDER: readonly string[] = ['hr', 'bensup', 'fin', 'inv', 'kit'];

// PHONE: the bottom bar's tabs are ~75px wide on a phone, so each module gets a short name there
// (the sidebar and the drawer keep the full one).
const MODULE_BAR_SHORT: Readonly<Record<string, string>> = {
  hr: 'الموظفون',
  bensup: 'الأسر',
  fin: 'الحسابات',
  inv: 'المخزون',
  kit: 'المطبخ',
};

@Component({
  selector: 'app-shell',
  imports: [RouterLink, RouterOutlet, AppSidebar, AppTopbar, AmsDialog, AmsIcon, AmsToast],
  template: `
    <div class="app-shell">
      <app-sidebar
        [home]="homeLink()"
        [groups]="drawerGroups()"
        [activePageId]="activePage()?.id ?? null"
        [userName]="permissionService.displayName()"
        [userRole]="primaryRole()"
        [open]="drawerOpen()"
        [rail]="collapsed()"
        [pinnedIds]="pinnedIds()"
        [width]="sidebarChosen()"
        (widthChanged)="setSidebarWidth($event)"
        (signedOut)="signOut()"
        (navigated)="drawerOpen.set(false)"
        (collapseToggled)="toggleCollapsed()"
        (closed)="closeMenu()"
        (pinToggled)="togglePin($event)"
      />
      @if (drawerOpen()) {
        <div class="app-shell__scrim" (click)="drawerOpen.set(false)" aria-hidden="true"></div>
      }
      <div class="app-shell__main">
        <app-topbar [scope]="scope()" [bell]="bell()" (menuToggled)="drawerOpen.set(!drawerOpen())" />
        <main class="app-shell__content" id="main" [attr.data-density]="compact() ? 'compact' : null">
          <router-outlet />
        </main>
      </div>
      <!-- HR-REDESIGN (D4): up to 900px the modules are a bottom tab bar; the menu lists the chosen module's pages. -->
      <nav class="app-shell__modbar" aria-label="الوحدات" data-testid="module-bar">
        @for (g of moduleTabs(); track g.label) {
          <a
            class="app-shell__modtab"
            [class.app-shell__modtab--on]="g.active"
            [routerLink]="g.path"
            [queryParams]="g.query"
            [attr.aria-current]="g.active ? 'page' : null"
            [attr.data-mod-tab]="g.id"
            (click)="narrowModuleId.set(g.id)"
          >
            <ams-icon [name]="g.icon" [size]="20" />
            <span>{{ g.label }}</span>
          </a>
        }
      </nav>
    </div>
    <ams-toast />
    <!-- SEC-3: two minutes before the idle sign-out. -->
    <ams-dialog
      [open]="idleWarning() !== null"
      title="هل ما زلت تعمل؟"
      saveLabel="متابعة العمل"
      cancelLabel="إغلاق"
      testId="idle-warning"
      (saved)="idle.extend()"
      (closed)="idle.extend()"
    >
      <p>سيتم تسجيل خروجك لعدم النشاط خلال {{ idleWarning() }} — اختر «متابعة العمل» للبقاء مسجلًا.</p>
    </ams-dialog>
  `,
  host: { '[class.shell--rail]': 'collapsed()', '(document:keydown.escape)': 'onEscape()' },
  // SFW: the record windows stop at the sidebar («حتى القائمة») - its width, measured (256, or the 72px rail).
  providers: [{ provide: AMS_WINDOW_SIDEBAR, useFactory: () => signal(0) }],
})
export class Shell {
  protected readonly permissionService = inject(PermissionService);
  private readonly scopeStore = inject(ScopeStore);
  private readonly fundScope = inject(FundScopeStore);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly navBadgeService = inject(NavBadgeService);
  private readonly authService = inject(AuthService);
  private readonly tokenStore = inject(TokenStore);
  protected readonly idle = inject(IdleService);
  private readonly router = inject(Router);
  private readonly sidebarWidth = inject(AMS_WINDOW_SIDEBAR) as WritableSignal<number>;
  private readonly sidebarEl = viewChild(AppSidebar, { read: ElementRef });
  private readonly topbar = viewChild.required(AppTopbar);

  /** «m:ss» left before the idle sign-out, or null while no warning is due. */
  protected readonly idleWarning = computed(() => {
    const left = this.idle.warningLeftMs();
    if (left === null) return null;
    const seconds = Math.max(0, Math.ceil(left / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  });

  protected readonly drawerOpen = signal(false);
  /** The narrow menu lies over the page: what is open under it does not take Escape. */
  private readonly menuOverlay = useOverlay(() => this.drawerOpen(), 'menu-drawer');

  /** UIA-S: the user's own sidebar collapse (the 901–1199px rail is forced by CSS whatever this says). */
  protected readonly collapsed = signal(readJson<unknown>(COLLAPSED_KEY, false) === true);
  /** DS: the width the user dragged the sidebar to (the default until then). */
  protected readonly sidebarChosen = signal(clampSidebarWidth(readJson<unknown>(WIDTH_KEY, null)));

  /** UIA-S: pinned page ids, per signed-in employee; no employee id → nothing is read or written. */
  private readonly pinsKey = computed(() => {
    const id = this.permissionService.employeeId();
    return id ? `${PINS_KEY_PREFIX}${id}` : null;
  });
  private readonly storedPins = signal<readonly string[]>([]);

  private readonly has = (p: string) => this.permissionService.has(p);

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

  private readonly urlParts = computed(() => {
    const [path, search = ''] = this.currentUrl().split('#')[0].split('?');
    return { path, query: new URLSearchParams(search) };
  });

  protected readonly activePage = computed<IaPage | null>(() => pageForPath(this.urlParts().path));

  /** J (D-1, R9): Inventory and Kitchen pages use the compact density (`styles/_j.scss`); other modules keep theirs. */
  protected readonly compact = computed(() => {
    const id = this.activePage()?.id;
    if (!id) return false;
    const group = IA_GROUPS.find((g) => g.pages.some((p) => p.id === id));
    return group?.id === 'inv' || group?.id === 'kit';
  });

  private readonly narrow = mediaSignal(NARROW_QUERY);

  /** HR-REDESIGN (D4): the module the narrow menu lists - the active page's module, else the last one tapped. */
  protected readonly narrowModuleId = signal<string | null>(null);

  /** HR-REDESIGN (D4): the bottom bar - one tab per module the caller can open (its first page), in the owner's order. */
  protected readonly moduleTabs = computed(() => {
    const activeId = this.activePage()?.id ?? null;
    const chosen = this.narrowModuleId();
    return this.groups()
      .filter((g): g is SidebarGroupLinks & { id: string } => g.id !== null && MODULE_BAR_ORDER.includes(g.id))
      .sort((a, b) => MODULE_BAR_ORDER.indexOf(a.id) - MODULE_BAR_ORDER.indexOf(b.id))
      .map((g) => ({
        id: g.id,
        label: MODULE_BAR_SHORT[g.id] ?? g.label,
        icon: g.icon,
        path: g.pages[0].path,
        query: g.pages[0].query,
        active: activeId !== null ? g.pages.some((p) => p.id === activeId) : g.id === chosen,
      }));
  });

  /** HR-REDESIGN (D4): above 900px the whole nav; at 900px and below the root items plus the chosen module only. */
  protected readonly drawerGroups = computed<readonly SidebarGroupLinks[]>(() => {
    const all = this.groups();
    if (!this.narrow()) return all;
    const chosen = this.narrowModuleId() ?? this.moduleTabs()[0]?.id ?? null;
    return all.filter((g) => g.id === null || g.id === chosen);
  });

  /** The header scope of the tab on screen (the old per-URL-prefix rule, now per tab). */
  protected readonly scope = computed<IaScope>(() => {
    const page = this.activePage();
    if (!page || page.tabs.length === 0) return null;
    return resolveTab(page, this.urlParts().query.get(page.tabParam), this.has, this.urlParts().query.has('open') || this.urlParts().query.has('new'))?.scope ?? null;
  });

  /** The badge counts of a page's visible tabs, one entry per badge key (a key shared by two tabs counts once). */
  private pageCounts(page: IaPage): { key: string; count: number; tabId: string; label: string }[] {
    const seen = new Set<string>();
    const out: { key: string; count: number; tabId: string; label: string }[] = [];
    for (const t of page.tabs) {
      if (!tabAllowed(t, this.has)) continue;
      for (const key of t.badgeKeys ?? []) {
        if (seen.has(key)) continue;
        seen.add(key);
        const count = this.navBadgeService.count(key) ?? 0;
        if (count > 0) out.push({ key, count, tabId: t.id, label: t.label });
      }
    }
    return out;
  }

  private link(page: IaPage): SidebarPageLink {
    const { path, query } = pageLink(page, this.has);
    const total = this.pageCounts(page).reduce((sum, c) => sum + c.count, 0);
    return { id: page.id, label: page.label, icon: page.icon, path, query, badge: total > 0 ? total : null };
  }

  protected readonly groups = computed<readonly SidebarGroupLinks[]>(() =>
    IA_GROUPS.map((g) => ({
      id: g.id,
      label: g.label,
      icon: g.icon,
      pages: g.pages.filter((p) => pageAllowed(p, this.has)).map((p) => this.link(p)),
    })).filter((g) => g.pages.length > 0),
  );

  /** D-3: every non-zero count the user can see, each a link to its tab; a key shared by two pages is listed once. */
  protected readonly bell = computed<readonly BellItem[]>(() => {
    const seen = new Set<string>();
    const items: BellItem[] = [];
    for (const g of IA_GROUPS) {
      for (const page of g.pages) {
        if (!pageAllowed(page, this.has)) continue;
        for (const c of this.pageCounts(page)) {
          if (seen.has(c.key)) continue;
          seen.add(c.key);
          const query = page.tabs.length > 1 || page.requiresTab ? { [page.tabParam]: c.tabId } : null;
          items.push({ key: c.key, label: c.label, count: c.count, path: page.path, query });
        }
      }
    }
    return items;
  });

  /** A pin to a page the user can no longer open is dropped (and the stored list rewritten, in the constructor). */
  protected readonly pinnedIds = computed<readonly string[]>(() => {
    const allowed = new Set(this.groups().flatMap((g) => (g.id === null ? [] : g.pages.map((p) => p.id))));
    return this.storedPins().filter((id) => allowed.has(id)).slice(0, MAX_PINS);
  });

  protected readonly homeLink = computed<SidebarPageLink>(() => {
    const total = this.bell().reduce((sum, b) => sum + b.count, 0);
    return { id: IA_HOME.id, label: IA_HOME.label, icon: IA_HOME.icon, path: IA_HOME.path, query: null, badge: total > 0 ? total : null };
  });

  constructor() {
    // SFW: keep AMS_WINDOW_SIDEBAR in step with the sidebar's real width (collapse, the forced 901-1199px rail).
    effect((onCleanup) => {
      const el = this.sidebarEl()?.nativeElement as HTMLElement | undefined;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const measure = (): void => this.sidebarWidth.set(Math.round(el.getBoundingClientRect().width));
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      measure();
      onCleanup(() => observer.disconnect());
    });
    this.idle.start((reason) => void this.endSession(reason));
    // `ensure*Loaded()` is idempotent, so re-running on every scope change only fires the first load of a session.
    effect(() => {
      const scope = this.scope();
      if (scope === 'warehouse') this.scopeStore.ensureWarehouseScopeLoaded();
      if (scope === 'fund' && this.fundScope.canRead()) this.fundScope.ensureLoaded();
    });
    // HR-REDESIGN (D4): the narrow menu follows the module of the page on screen.
    const followPage = (): void => {
      const id = this.activePage()?.id;
      const group = id ? this.groups().find((g) => g.id !== null && g.pages.some((p) => p.id === id)) : undefined;
      if (group?.id) this.narrowModuleId.set(group.id);
    };
    effect(followPage);
    // A module was pressed and the page on screen kept its user (`leaveGuard`): the bar goes back to that page's module.
    this.router.events.pipe(filter((event) => event instanceof NavigationCancel), takeUntilDestroyed()).subscribe(followPage);
    // Closing the drawer on every navigation (a link inside it, or the browser's back).
    effect(() => {
      this.currentUrl();
      this.drawerOpen.set(false);
    });
    effect(() => {
      const key = this.pinsKey();
      const raw = key ? readJson<unknown>(key, []) : [];
      this.storedPins.set(Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : []);
    });
    effect(() => {
      const key = this.pinsKey();
      const kept = this.pinnedIds();
      if (key && this.groups().length > 0 && kept.length !== this.storedPins().length) writeJson(key, kept);
    });
  }

  protected setSidebarWidth(width: number): void {
    this.sidebarChosen.set(clampSidebarWidth(width));
    writeJson(WIDTH_KEY, this.sidebarChosen());
  }

  /** «إغلاق» or Escape: closes the phone menu and gives focus back to the button that opened it. */
  protected closeMenu(): void {
    this.drawerOpen.set(false);
    this.topbar().focusMenuButton();
  }

  protected onEscape(): void {
    if (this.drawerOpen() && this.menuOverlay.isTop()) this.closeMenu();
  }

  protected toggleCollapsed(): void {
    this.collapsed.update((v) => !v);
    writeJson(COLLAPSED_KEY, this.collapsed());
  }

  protected togglePin(id: string): void {
    const key = this.pinsKey();
    if (!key) return;
    const current = this.pinnedIds();
    const next = current.includes(id) ? current.filter((p) => p !== id) : current.length < MAX_PINS ? [...current, id] : current;
    this.storedPins.set(next);
    writeJson(key, next);
  }

  /** M9 F3/R4: the scope/reference/badge reset happens here, the one `layout` call site that reaches all three, right
   * after the server-side logout and before the next employee could sign in on this same tab. */
  protected async signOut(): Promise<void> {
    this.idle.stop();
    await firstValueFrom(this.authService.logout());
    this.scopeStore.reset();
    this.referenceStore.invalidateAll();
    this.navBadgeService.reset();
    await this.router.navigateByUrl('/login');
  }

  /** SEC-3: the idle clock or the session's end. This tab clears itself first (no broadcast - every tab shares the same
   * clock and ends on its own), so a sibling's sign-out message never freezes it with the "session changed" notice. */
  private async endSession(reason: IdleEnd): Promise<void> {
    writeSignOutNotice(reason);
    this.tokenStore.clear();
    await this.signOut();
  }
}
