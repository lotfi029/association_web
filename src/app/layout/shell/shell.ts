import { afterNextRender, Component, computed, DestroyRef, Directive, effect, ElementRef, inject, Injector, signal, untracked, viewChild, WritableSignal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationCancel, NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, firstValueFrom, map } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { IdleEnd, IdleService } from '@core/auth/idle.service';
import { writeSignOutNotice } from '@core/auth/sign-out-notice';
import { TokenStore } from '@core/auth/token-store';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { IA_GROUPS, IA_HOME, IaPage, IaScope, pageForPath, pageInMenu, pageLink, resolveTab } from '@core/nav/ia';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { waitingTotal, waitingWork } from '@core/nav/waiting-work';
import { NotificationNumber } from '@core/notifications/notification-number';
import { PushClick } from '@core/notifications/push-click';
import { PushDevice } from '@core/notifications/push-device';
import { NOTIFICATIONS_WINDOW } from '@core/notifications/notifications-window';
import { PermissionService } from '@core/permissions/permission.service';
import { leaveUnasked, mayLeavePage } from '@core/router/leave-guard';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { PinStore } from '@data/reference/pin.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsDialog } from '@ui/dialog/dialog';
import { AMS_WINDOW_SIDEBAR } from '@ui/drawer/window-size';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { OverlayStack, useOverlay } from '@ui/overlay/overlay-stack';
import { TypedWork } from '@ui/overlay/typed-work';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { AmsToast } from '@ui/toast/toast';
import { roleLabel } from '@util/enum-labels';
import { readJson, writeJson } from '@util/safe-storage';
import { Saves } from '@util/saves';
import { AppSidebar, clampSidebarWidth, holdsPage, MAX_PINS, mediaSignal, SidebarGroupLinks, SidebarPageLink } from './app-sidebar';
import { AppTopbar } from './app-topbar';

/**
 * The composed app shell: the light teal frame - the sidebar (`app-sidebar`) and the top bar (`app-topbar`) - around
 * the routed page. Everything the chrome shows comes from the one IA table
 * (`core/nav/ia.ts`), filtered by the caller's permissions exactly like the pages themselves:
 * - a nav item shows when any of its tabs does (N3);
 * - the waiting work (`core/nav/waiting-work.ts`) gives every count: each page's, each module's and the total on «الرئيسية»;
 * - the bell «الإشعارات» counts what the person has not read (`core/notifications/notification-number.ts`);
 * - the header scope (warehouse / kitchen / fund) is the current tab's, the same stores as before.
 *
 * `layout` may reach `data/reference` for the scope stores (the ESLint carve-out); nothing else here touches data.
 */
const COLLAPSED_KEY = 'ams.sidebar.collapsed';
/** DS: the expanded sidebar's width, set by dragging its edge. */
const WIDTH_KEY = 'ams.sidebar.width';
/** HR-REDESIGN (D4): at this width and below the bottom bar holds the modules and the menu lists one module's pages. */
const NARROW_QUERY = '(max-width: 900px)';
/** HR-REDESIGN: the bottom bar's module order (the owner's order), whatever the order of `IA_GROUPS`. */
const MODULE_BAR_ORDER: readonly string[] = ['hr', 'bensup', 'fin', 'inv', 'kit'];
/** A press on a push waits for a save: how often it looks again. */
const SAVING_CHECK_MS = 200;

/** Its question opens in the side window, which lies above every form; a centred one lies under them. */
@Directive({ selector: 'ams-leave-confirm[appOverWindows]', providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }] })
class OverWindows {}

@Component({
  selector: 'app-shell',
  imports: [RouterLink, RouterOutlet, AppSidebar, AppTopbar, AmsDialog, AmsIcon, AmsLeaveConfirm, AmsToast, OverWindows],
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
        [pinned]="pinned()"
        [width]="sidebarChosen()"
        (widthChanged)="setSidebarWidth($event)"
        (signedOut)="askToSignOut()"
        (navigated)="drawerOpen.set(false)"
        (collapseToggled)="toggleCollapsed()"
        (closed)="closeMenu()"
        (pinToggled)="pins.toggle($event)"
      />
      @if (drawerOpen()) {
        <div class="app-shell__scrim" (click)="drawerOpen.set(false)" aria-hidden="true"></div>
      }
      <div class="app-shell__main">
        <app-topbar
          [scope]="scope()"
          [notifications]="notifications()"
          (notificationsOpened)="openNotifications()"
          (menuToggled)="drawerOpen.set(!drawerOpen())"
        />
        <main class="app-shell__content" id="main">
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
    <!-- A push was pressed while something is typed in a window over the page. -->
    <ams-leave-confirm appOverWindows />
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
  private readonly outlet = viewChild.required(RouterOutlet);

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
        label: g.label,
        icon: g.icon,
        path: g.pages[0].path,
        query: g.pages[0].query,
        active: activeId !== null ? holdsPage(g, activeId) : g.id === chosen,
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

  /** The work that waits for this person: the one source of every count in the frame. */
  private readonly waiting = computed(() => waitingWork(this.has, (key) => this.navBadgeService.count(key)));

  private link(page: IaPage): SidebarPageLink {
    const { path, query } = pageLink(page, this.has);
    const badge = waitingTotal(this.waiting().filter((w) => w.page.id === page.id)) || null;
    return { id: page.id, label: page.label, icon: page.icon, path, query, badge };
  }

  protected readonly groups = computed<readonly SidebarGroupLinks[]>(() =>
    IA_GROUPS.map((g) => ({
      id: g.id,
      label: g.label,
      icon: g.icon,
      badge: waitingTotal(this.waiting().filter((w) => w.group.id === g.id)) || null,
      pages: g.pages.filter((p) => pageInMenu(p, this.has)).map((p) => this.link(p)),
      unlisted: g.pages.filter((p) => p.unlisted).map((p) => p.id),
    })).filter((g) => g.pages.length > 0),
  );

  /** Every page inside a module that the person may open, by its id: what can be pinned. */
  private readonly pinnable = computed(
    () => new Map(this.groups().flatMap((g) => (g.id === null ? [] : g.pages.map((page) => [page.id, { page, module: g.label }] as const)))),
  );

  private readonly pinStore = inject(PinStore);
  private readonly notificationNumber = inject(NotificationNumber);
  private readonly pushDevice = inject(PushDevice);
  private readonly pushClick = inject(PushClick);
  private readonly typedWork = inject(TypedWork);
  private readonly saves = inject(Saves);
  private readonly errors = inject(ErrorDisplayService);
  private readonly overlays = inject(OverlayStack);
  private readonly leaveWindows = viewChild.required(AmsLeaveConfirm);
  private readonly injector = inject(Injector);

  /** association_docs#304: null, and no bell, while the API says that the notification center is not open for the person. */
  protected readonly notifications = computed(() => (this.pinStore.notificationsBell() ? { unread: this.notificationNumber.unread() } : null));

  protected openNotifications(): void {
    this.injector.get(NOTIFICATIONS_WINDOW).open();
  }

  /** A press on a push is being followed; another one meanwhile takes its place. */
  private following = false;

  /** What a pressed push leads to opens, when the page on screen may be left. It waits for the next sign-in when the session is over. */
  private async followPush(): Promise<void> {
    if (this.following || this.sessionOver()) return;
    this.following = true;
    try {
      const mayOpen = await this.clearPage();
      if (mayOpen === null) return;
      const windows = this.injector.get(NOTIFICATIONS_WINDOW);
      for (let target = this.pushClick.waiting(); target; target = this.pushClick.waiting()) {
        if (mayOpen && !(await windows.follow(target))) return;
        this.pushClick.done(target);
      }
    } catch (error) {
      // It stays unread in the bell.
      this.errors.toastFailure(error, 'تعذّر فتح الإشعارات.');
      const target = this.pushClick.waiting();
      if (target) this.pushClick.done(target);
    } finally {
      this.following = false;
    }
  }

  /** The session is over in this window, or ends within the second (a computer that slept). */
  private sessionOver(): boolean {
    return this.gone || this.tokenStore.changedElsewhere() || !!this.tokenStore.endedHere || this.idle.check() !== null;
  }
  private gone = false;

  /** What the page on screen says of being left, once nothing is being saved in it or in a window over it: what is closed in the middle of
   * a save never says whether it was saved. Null when the session ended first. */
  private async askPage(): Promise<{ readonly page: object | null; readonly answer: true | Promise<boolean> } | null> {
    for (;;) {
      const page = this.outlet().isActivated ? this.outlet().component : null;
      const answer = !this.saves.any() && !this.typedWork.saving() && mayLeavePage(page);
      if (answer) return { page, answer };
      await new Promise((again) => setTimeout(again, SAVING_CHECK_MS));
      if (this.sessionOver()) return null;
    }
  }

  /** Nothing lies over the page any more, and nothing typed is lost unasked: false when the person stays with it, null when the press waits
   * for the next sign-in. */
  private async clearPage(): Promise<boolean | null> {
    if (this.drawerOpen() || this.idleWarning() !== null) {
      // The phone's menu closes, and a press on a push says that the person is there.
      this.drawerOpen.set(false);
      this.idle.extend();
      await new Promise<void>((rendered) => afterNextRender({ read: () => rendered() }, { injector: this.injector }));
    }
    const asked = await this.askPage();
    if (!asked) return null;
    const { page, answer } = asked;
    // Only a page or a window with something typed answers later.
    if (!(await answer)) return false;
    if (answer === true) {
      if (this.typedWork.any()) {
        if (!(await this.leaveWindows().mayLeave({ saving: false, changed: true }))) return false;
      } else {
        this.injector.get(NOTIFICATIONS_WINDOW).close();
        if (this.overlays.isEmpty()) return true;
      }
    }
    // Also from «الرئيسية» itself: the windows over it go.
    return (await leaveUnasked(page, () => this.router.navigateByUrl('/home', { onSameUrlNavigation: 'reload' }))) !== false;
  }

  /** OP-71: the person's pinned pages, kept on the server. */
  protected readonly pins = this.pinStore.list('menuPins', { canOpen: (id) => this.pinnable().has(id), limit: MAX_PINS });

  /** «المثبّتة»: two pages with one name («الإعدادات») each say their module. */
  protected readonly pinned = computed<readonly SidebarPageLink[]>(() => {
    const pins = this.pins.ids().flatMap((id) => this.pinnable().get(id) ?? []);
    return pins.map(({ page, module }) => (pins.filter((p) => p.page.label === page.label).length > 1 ? { ...page, module } : page));
  });

  protected readonly homeLink = computed<SidebarPageLink>(() => ({
    id: IA_HOME.id,
    label: IA_HOME.label,
    icon: IA_HOME.icon,
    path: IA_HOME.path,
    query: null,
    badge: waitingTotal(this.waiting()) || null,
  }));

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
    effect(() => {
      if (this.pinStore.notificationsBell()) this.notificationNumber.start();
      else this.notificationNumber.stop();
    });
    effect(() => {
      const key = this.pinStore.pushKey();
      untracked(() => (key ? this.pushDevice.start(key) : this.pushDevice.stop()));
    });
    effect(() => {
      if (this.pinStore.notificationsBell() && this.pushClick.waiting()) untracked(() => void this.followPush());
    });
    inject(DestroyRef).onDestroy(() => {
      this.gone = true;
      this.notificationNumber.stop();
      this.pushDevice.stop();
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
      const id = this.activePage()?.id ?? null;
      const group = this.groups().find((g) => g.id !== null && holdsPage(g, id));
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

  /** «تسجيل الخروج»: the page on screen asks first about what is not saved, before anything of the session ends. */
  protected async askToSignOut(): Promise<void> {
    // The phone's menu lies over the page, and so over its question.
    this.drawerOpen.set(false);
    const outlet = this.outlet();
    if (!(await mayLeavePage(outlet.isActivated ? outlet.component : null))) return;
    this.idle.stop();
    // Only the button says that they leave this device: a session that ends by itself keeps its pushes (association_docs#309).
    await this.pushDevice.leave();
    await this.signOut();
  }

  /** M9 F3/R4: the scope/reference/badge reset happens here, the one `layout` call site that reaches all three, right
   * after the server-side logout and before the next employee could sign in on this same tab. */
  private async signOut(): Promise<void> {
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
