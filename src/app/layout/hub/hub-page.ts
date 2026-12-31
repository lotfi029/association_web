import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import { Component, computed, DestroyRef, effect, forwardRef, inject, Injector, runInInjectionContext, signal, TemplateRef, Type, untracked, viewChild, viewChildren } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map, type Observable } from 'rxjs';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { waitingTotal, waitingWork } from '@core/nav/waiting-work';
import { PermissionService } from '@core/permissions/permission.service';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { IA_GROUPS, IA_PAGES, IaPage, pageAllowed, pageLink, REPORT_CATEGORY_ICON, resolveTab, tabAllowed } from '@core/nav/ia';
import { AmsIcon } from '@ui/icon/icon';
import { AMS_PAGE_AROUND, type PageAround } from '@ui/page-frame/page-frame';
import { AmsPageHeader } from '@ui/page-header/page-header';
import { AmsMenuButton, MenuItem } from '@ui/menu-button/menu-button';
import { AmsTabs, TabItem } from '@ui/tabs/tabs';
import { HubSide, HubSideGroup, HubSideItem } from './hub-side';
import type { CatalogCard, CatalogSection } from './report-catalog';

/** One entry of a side-list hub's tab (a report of a module's registry). */
export interface HubSideEntry {
  readonly key: string;
  readonly label: string;
  /** R2W8: the entry is listed only with one of these (a report gated beyond its tab, e.g. `Finance.Loans.View`). */
  readonly anyOf?: readonly string[];
  /** UIA-R: the catalog card's line (the registry's description). */
  readonly description?: string;
  /** The heading the catalog lists the entry under; the entries come in their groups' order. */
  readonly group?: string;
}

/** R2W8: a side entry is listed when it names no permission or the caller holds one of its `anyOf`. */
export function sideEntryVisible(entry: HubSideEntry, has: (permission: string) => boolean): boolean {
  return !entry.anyOf || entry.anyOf.some(has);
}

/** A side-list item that opens another page (R1 / plan / R2 → the list their report is launched from). */
export interface HubSideLink {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  /** The heading the catalog lists the link under, after that group's reports. */
  readonly group?: string;
  readonly path: string;
  readonly query: Record<string, string> | null;
  readonly anyOf: readonly string[];
  readonly allOf?: readonly string[];
}

/** Per tab id, the words its side-list item is also found by. Called in an injection context with the tabs the caller
 * may open, so it reads nothing they could not open themselves. */
export type HubKeywordLoader = (tabIds: readonly string[]) => Observable<Readonly<Record<string, readonly string[]>>>;

/** Route data of a hub page: the IA page id and, per tab id, the lazy loader of the screen that tab hosts. */
export interface HubRouteData {
  readonly pageId: string;
  readonly loaders: Readonly<Record<string, () => Promise<Type<unknown>>>>;
  /** D2 (Reports): per tab, its entries (lazy — the module's registry) and the query param that picks one. */
  readonly sideEntries?: Readonly<Record<string, () => Promise<readonly HubSideEntry[]>>>;
  readonly sideParam?: string;
  readonly sideLinks?: Readonly<Record<string, readonly HubSideLink[]>>;
  /** A search over a side list of sections; `keywords` (lazy) lets it find a section by a value inside it. */
  readonly sideSearch?: { readonly placeholder: string; readonly keywords?: () => Promise<HubKeywordLoader> };
}

/**
 * D1 (design v2): one page of the new IA hosting today's screens as tabs (docs/DESIGN-V2-PLAN.md §1.2, D1 row).
 * The tab comes from the page's query param (`tab`, `s`, `m`); a tab shows only when the caller holds its old
 * route's permission (N3) — a URL naming a tab the caller can't open goes to /not-authorized as its old route did; no
 * tab (or an unknown one) opens the first tab they can. Switching tab
 * replaces the query (so a drawer's `?open=` of one tab never leaks into the next).
 *
 * A page with several tabs renders the v2 header + tab strip and visually tucks the hosted screen's own title under it
 * (still in the accessibility tree); a single-screen page renders the screen alone. Later sessions (D2–D7) replace a
 * hub with the artboard's real page, one module at a time.
 */
@Component({
  selector: 'app-hub-page',
  imports: [NgComponentOutlet, NgTemplateOutlet, RouterLink, AmsIcon, AmsMenuButton, AmsPageHeader, AmsTabs, HubSide],
  template: `
    <!-- The module's settings, off its menu (IaPage.unlisted): in the header, or above a page that has its own. -->
    <ng-template #settingsLink>
      @if (moduleSettings(); as m) {
        <a class="hub__settings" [routerLink]="m.path" [queryParams]="m.query" data-testid="module-settings-link"><ams-icon name="settings" [size]="18" />{{ m.label }}</a>
      }
    </ng-template>
    @if (page(); as p) {
      @if (p.layout === 'catalog' && sideKey()) {
        <!-- UIA-R: a report, full width. The one h1 is the page's (read by a screen reader; the breadcrumb shows it). -->
        <!-- On a page frame the report's own top is the frame's. -->
        <div class="hub hub--report" [attr.data-page-id]="p.id" [attr.data-tab-id]="activeTab()?.id ?? null">
          <h1 class="sr-only">{{ p.title ?? p.label }}</h1>
          <div class="hub__panel hub__panel--report">
            @if (component(); as c) {
              <ng-container *ngComponentOutlet="c" />
            }
          </div>
        </div>
      } @else if (p.layout === 'catalog') {
        <!-- UIA-R: the Reports catalog (no \`r\`). data-side-ready is kept beside data-catalog-ready for older proofs. -->
        <div
          class="hub hub--catalog"
          [attr.data-page-id]="p.id"
          [attr.data-tab-id]="activeTab()?.id ?? null"
          [attr.data-catalog-ready]="sideReady() && catalogComponent() ? '' : null"
          [attr.data-side-ready]="sideReady() && catalogComponent() ? '' : null"
        >
          <!-- The catalog is on a page frame, which shows the title. -->
          <ng-template #hubTitle><ams-page-header [heading]="p.title ?? p.label" [subheading]="p.subtitle ?? ''" /></ng-template>
          @if (!framed()) {
            <ng-container [ngTemplateOutlet]="hubTitle" />
          }
          <div class="hub__panel hub__panel--catalog">
            <!-- Its own chunk (the hub page is in the initial bundle), loaded like the report screens. -->
            @if (catalogComponent(); as c) {
              <ng-container *ngComponentOutlet="c; inputs: { sections: catalog(), module: requested(), ready: sideReady(), failed: entriesFailed() }" />
            }
          </div>
        </div>
      } @else if (p.layout === 'side') {
        <div class="hub hub--side" [attr.data-page-id]="p.id" [attr.data-tab-id]="activeTab()?.id ?? null" [attr.data-side-ready]="sideReady() ? '' : null">
          <!-- A screen on a page frame shows these two in the frame: the title in its top, the list beside its content. -->
          <ng-template #hubTitle><ams-page-header [heading]="p.title ?? p.label" [subheading]="p.subtitle ?? ''" /></ng-template>
          <ng-template #hubSide let-folded>
            <app-hub-side
              [folds]="framed()"
              [folded]="framed() && folded"
              [groups]="sideGroups()"
              [active]="sideActive()"
              [label]="p.label"
              [testId]="data.sideEntries ? 'report-list' : 'section-list'"
              [searchable]="sideSearchable"
              [searchPlaceholder]="data.sideSearch?.placeholder ?? 'ابحث عن تقرير'"
              [emptyText]="data.sideEntries ? 'لا يوجد تقرير بهذا الاسم.' : data.sideSearch ? 'لا توجد قائمة بهذا الاسم.' : 'لا يوجد قسم بهذا الاسم.'"
              [pickLabel]="data.sideEntries ? 'التقرير' : 'القسم'"
              (searchFocused)="loadKeywords()"
              (picked)="pick($event)"
            />
          </ng-template>
          @if (!framed()) {
            <ng-container [ngTemplateOutlet]="hubTitle" />
          }
          <div [class.hub__split]="!framed()" [class.hub__split--short]="!framed() && !sideSearchable">
            @if (!framed()) {
              <ng-container [ngTemplateOutlet]="hubSide" [ngTemplateOutletContext]="{ $implicit: false }" />
            }
            <div class="hub__panel hub__panel--side">
              @if (component(); as c) {
                <ng-container *ngComponentOutlet="c" />
              }
            </div>
          </div>
        </div>
      } @else {
      <div class="hub" [attr.data-page-id]="p.id" [attr.data-tab-id]="activeTab()?.id ?? null">
        @if (multi()) {
          <!-- A screen on a page frame shows these two in the frame's top (\`AMS_PAGE_AROUND\`). -->
          <ng-template #hubTitle>
            <ams-page-header [heading]="p.title ?? p.label" [subheading]="p.subtitle ?? ''">
              <ng-container [ngTemplateOutlet]="settingsLink" />
              @if (actions().length && !framed()) {
                <ng-container [ngTemplateOutlet]="hubMenu" [ngTemplateOutletContext]="{ $implicit: true }" />
              }
            </ams-page-header>
          </ng-template>
          <!-- On a frame it is the main button, or a quiet one beside the main button of the screen itself. -->
          <ng-template #hubMenu let-main>
            <ams-menu-button [label]="p.actionsLabel ?? 'جديد'" [items]="actions()" [variant]="main ? 'primary' : 'secondary'" />
          </ng-template>
          <ng-template #hubTabs>
            <div class="hub__line">
            <ams-tabs label="تبويبات الصفحة" [tabs]="tabItems()" [active]="stripId()" [panels]="true" (activeChange)="select($event)" />
            <!-- BRD: the sub-screens of the tab on screen (IaTab.under); on one of them, the way back to its tab. -->
            @if (subLinks().length) {
              <nav class="hub__subs" aria-label="صفحات تابعة" data-testid="hub-subs">
                @if (activeTab()?.under) {
                  <a class="hub__sub hub__sub--back" [routerLink]="p.path" [queryParams]="backQuery()" data-testid="hub-sub-back">{{ parentLabel() }}</a>
                }
                @for (s of subLinks(); track s.id) {
                  <a class="hub__sub" [class.is-on]="s.on" [attr.aria-current]="s.on ? 'page' : null" [routerLink]="p.path" [queryParams]="s.query" [attr.data-testid]="'hub-sub-' + s.id">{{ s.label }}</a>
                }
              </nav>
            }
            </div>
          </ng-template>
          @if (!framed()) {
            <ng-container [ngTemplateOutlet]="hubTitle" />
            <ng-container [ngTemplateOutlet]="hubTabs" />
          }
        } @else if (!framed()) {
          <ng-container [ngTemplateOutlet]="settingsLink" />
        }
        @if (component(); as c) {
          <div
            class="hub__panel"
            [class.hub__panel--tabbed]="multi()"
            [attr.role]="multi() && !framed() ? 'tabpanel' : null"
            [attr.id]="framed() ? null : panelId()"
          >
            <ng-container *ngComponentOutlet="c" />
          </div>
        }
      </div>
      }
    }
  `,
  styleUrl: './hub-page.scss',
  host: { style: 'display: contents' },
  providers: [{ provide: AMS_PAGE_AROUND, useExisting: forwardRef(() => HubPage) }],
})
export class HubPage implements AsksBeforeLeaving, PageAround {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly badges = inject(NavBadgeService);
  private readonly injector = inject(Injector);

  protected readonly data = this.route.snapshot.data as HubRouteData;
  /** The side list has a search. One without is a short list, and the page and the list are both laid out for that. */
  protected readonly sideSearchable = !!this.data.sideEntries || !!this.data.sideSearch;
  protected readonly page = signal<IaPage | null>(IA_PAGES.find((p) => p.id === this.data.pageId) ?? null);
  protected readonly multi = computed(() => (this.page()?.tabs.length ?? 0) > 1);

  // RD2 (A4): a `tabFromPath` page reads its section from the path (`<path>/:section`), the others from the query.
  protected readonly requested = this.page()?.tabFromPath
    ? toSignal(this.route.paramMap.pipe(map((p) => p.get('section'))), { initialValue: this.route.snapshot.paramMap.get('section') })
    : toSignal(this.route.queryParamMap.pipe(map((q) => q.get(this.page()?.tabParam ?? 'tab'))), {
        initialValue: this.route.snapshot.queryParamMap.get(this.page()?.tabParam ?? 'tab'),
      });

  /** BS-W6: a URL opening a record (`?open=` / `?new=`) with no tab lands on the page's `drawerTab`. */
  private readonly opensRecord = toSignal(this.route.queryParamMap.pipe(map((q) => q.has('open') || q.has('new'))), {
    initialValue: this.route.snapshot.queryParamMap.has('open') || this.route.snapshot.queryParamMap.has('new'),
  });

  // association_docs#252: the parts a screen on a page frame shows in the frame's top, in place of this page.
  readonly frames = signal(0);
  protected readonly framed = computed(() => this.frames() > 0);
  readonly title = viewChild<TemplateRef<unknown>>('hubTitle');
  readonly tabs = viewChild<TemplateRef<unknown>>('hubTabs');
  private readonly settingsLink = viewChild<TemplateRef<unknown>>('settingsLink');
  private readonly hubMenu = viewChild<TemplateRef<{ $implicit: boolean }>>('hubMenu');
  readonly menu = computed(() => (this.actions().length ? this.hubMenu() : undefined));
  readonly side = viewChild<TemplateRef<{ $implicit: boolean }>>('hubSide');
  readonly aside = computed(() => (this.multi() || !this.moduleSettings() ? undefined : this.settingsLink()));
  /** Only the strip of tabs opens a panel: a side list and the catalog have none. */
  readonly panelId = computed(() => (this.multi() && !this.page()?.layout ? `tabpanel-${this.stripId()}` : null));

  private readonly has = (p: string) => this.permissions.has(p);

  /** The settings page of this page's module, when the menu does not list it and the person may open one of its tabs. */
  protected readonly moduleSettings = computed(() => {
    const id = this.data.pageId;
    const settings = IA_GROUPS.find((g) => g.pages.some((p) => p.id === id))?.pages.find((p) => p.unlisted);
    return settings && settings.id !== id && pageAllowed(settings, this.has) ? { label: settings.label, ...pageLink(settings, this.has) } : null;
  });

  protected readonly activeTab = computed(() => {
    const page = this.page();
    return page ? resolveTab(page, this.requested(), this.has, this.opensRecord()) : null;
  });

  /** BRD: the strip's active tab - the tab on screen, or its parent when it is a sub-screen (`under`). */
  protected readonly stripId = computed(() => {
    const tab = this.activeTab();
    return tab?.under ?? tab?.id ?? '';
  });
  protected readonly parentLabel = computed(() => this.page()?.tabs.find((t) => t.id === this.stripId())?.label ?? '');
  protected readonly backQuery = computed(() => ({ [this.page()?.tabParam ?? 'tab']: this.stripId() }));
  /** BRD: the allowed sub-screens of the strip's active tab. */
  protected readonly subLinks = computed(() => {
    const page = this.page();
    const active = this.activeTab();
    if (!page || !active) return [];
    return page.tabs
      .filter((t) => t.under === this.stripId() && tabAllowed(t, this.has))
      .map((t) => ({ id: t.id, label: t.label, on: t.id === active.id, query: { [page.tabParam]: t.id } }));
  });

  /** The work that waits on this page: the same rows as the menu and «الرئيسية». */
  private readonly waiting = computed(() => waitingWork(this.has, (key) => this.badges.count(key)).filter((w) => w.page.id === this.page()?.id));

  protected readonly tabItems = computed<readonly TabItem[]>(() =>
    (this.page()?.tabs ?? [])
      .filter((t) => !t.under && tabAllowed(t, this.has))
      .map((t) => ({ tab: t, count: waitingTotal(this.waiting().filter((w) => w.tab.id === t.id)) || null }))
      .filter(({ tab, count }) => !tab.unlisted || count !== null || tab.id === this.activeTab()?.id)
      .map(({ tab, count }) => ({ id: tab.id, label: tab.label, count })),
  );

  /** D4: the header's «جديد» actions the caller may use (the create permission and the tab itself). */
  protected readonly actions = computed<readonly MenuItem[]>(() => {
    const page = this.page();
    if (!page?.actions) return [];
    return page.actions
      .filter((a) => this.has(a.permission) && page.tabs.some((t) => t.id === a.tab && tabAllowed(t, this.has)))
      .map((a) => ({ id: a.id, label: a.label, detail: a.detail, path: page.path, query: { [page.tabParam]: a.tab, new: '1', ...(a.query ?? {}) } }));
  });

  protected readonly component = signal<Type<unknown> | null>(null);
  private readonly outlets = viewChildren(NgComponentOutlet);

  /** For a route with `leaveGuard`: the hosted screen answers, when it is one that asks. */
  mayLeave(): boolean | Promise<boolean> {
    const screen = this.outlets()[0]?.componentInstance as Partial<AsksBeforeLeaving> | null | undefined;
    return screen?.mayLeave?.() ?? true;
  }
  private loadedFor: string | null = null;

  // ─── D2: the side list (Reports / Settings) ────────────────────────────────────────────────────────────────────

  private readonly entries = signal<Readonly<Record<string, readonly HubSideEntry[]>>>({});
  /** A tab's entries failed to load; the catalog says so. */
  protected readonly entriesFailed = signal(false);
  protected readonly sideKey = toSignal(this.route.queryParamMap.pipe(map((q) => (this.data.sideParam ? q.get(this.data.sideParam) : null))), {
    initialValue: this.data.sideParam ? this.route.snapshot.queryParamMap.get(this.data.sideParam) : null,
  });

  protected readonly sideGroups = computed<readonly HubSideGroup[]>(() => {
    const page = this.page();
    if (page?.layout !== 'side') return [];
    const allowed = page.tabs.filter((t) => tabAllowed(t, this.has));
    const param = this.data.sideParam;
    if (this.data.sideEntries && param) {
      const entries = this.entries();
      return allowed.map((t) => {
        const items: HubSideItem[] = (entries[t.id] ?? []).filter((e) => sideEntryVisible(e, this.has)).map((e) => ({
          id: `${t.id}:${e.key}`,
          label: e.label,
          tabId: t.id,
          report: e.key,
          query: { [page.tabParam]: t.id, [param]: e.key },
        }));
        for (const l of this.data.sideLinks?.[t.id] ?? []) {
          if (!l.anyOf.some(this.has) || !(l.allOf ?? []).every(this.has)) continue;
          items.push({ id: l.id, label: l.label, tabId: t.id, report: l.id, query: {}, link: { path: l.path, query: l.query }, hint: l.hint });
        }
        return { label: t.label, items };
      });
    }
    const keywords = this.keywords();
    const groups: { label: string; items: HubSideItem[] }[] = [];
    for (const t of allowed) {
      const label = t.group ?? '';
      let g = groups.find((x) => x.label === label);
      if (!g) groups.push((g = { label, items: [] }));
      g.items.push(
        page.tabFromPath
          ? { id: t.id, label: t.label, tabId: t.id, query: {}, link: { path: `${page.path}/${t.id}`, query: null }, keywords: keywords[t.id] }
          : { id: t.id, label: t.label, tabId: t.id, query: { [page.tabParam]: t.id }, keywords: keywords[t.id] },
      );
    }
    return groups;
  });

  /** The values inside each section, read once when the search box is first used. */
  private readonly keywords = signal<Readonly<Record<string, readonly string[]>>>({});
  private keywordsAsked = false;
  private left = false;
  private readonly destroyRef = ((): DestroyRef => {
    const ref = inject(DestroyRef);
    ref.onDestroy(() => (this.left = true));
    return ref;
  })();

  protected loadKeywords(): void {
    const load = this.data.sideSearch?.keywords;
    const page = this.page();
    if (!load || !page || this.keywordsAsked) return;
    this.keywordsAsked = true;
    const ids = page.tabs.filter((t) => tabAllowed(t, this.has)).map((t) => t.id);
    // The page may be left before the loader arrives: its injector is gone then, and there is nobody to search for.
    void load().then((read) => {
      if (this.left) return;
      runInInjectionContext(this.injector, () => read(ids)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe((k) => this.keywords.set(k));
    });
  }

  /** UIA-R: the catalog component, loaded on first need (kept out of the initial bundle). */
  protected readonly catalogComponent = signal<Type<unknown> | null>(null);

  /** UIA-R: the catalog — one section per allowed module, each entry gated exactly as the side list was
   * (`sideEntryVisible`; a link with its `anyOf` / `allOf`). */
  protected readonly catalog = computed<readonly CatalogSection[]>(() => {
    const page = this.page();
    const param = this.data.sideParam;
    if (page?.layout !== 'catalog' || !param) return [];
    const entries = this.entries();
    return page.tabs
      .filter((t) => tabAllowed(t, this.has))
      .map((t) => {
        const cards: CatalogCard[] = (entries[t.id] ?? [])
          .filter((e) => sideEntryVisible(e, this.has))
          .map((e) => ({
            id: e.key,
            label: e.label,
            description: e.description ?? '',
            group: e.group ?? null,
            path: page.path,
            query: { [page.tabParam]: t.id, [param]: e.key },
            external: false,
          }));
        for (const l of this.data.sideLinks?.[t.id] ?? []) {
          if (!l.anyOf.some(this.has) || !(l.allOf ?? []).every(this.has)) continue;
          cards.push({ id: l.id, label: l.label, description: l.hint, group: l.group ?? null, path: l.path, query: l.query ?? {}, external: true });
        }
        return { id: t.id, label: t.label, icon: REPORT_CATEGORY_ICON[t.id] ?? page.icon, cards };
      });
  });

  /** Every allowed tab's entries are in (the proofs read the list after this). */
  protected readonly sideReady = computed(() => {
    const page = this.page();
    if (!page || !this.data.sideEntries) return true;
    const entries = this.entries();
    return page.tabs.every((t) => !tabAllowed(t, this.has) || !this.data.sideEntries?.[t.id] || !!entries[t.id]);
  });

  protected readonly sideActive = computed(() => {
    const tab = this.activeTab();
    if (!tab) return null;
    if (!this.data.sideEntries) return tab.id;
    const key = this.sideKey() ?? this.entries()[tab.id]?.[0]?.key;
    return key ? `${tab.id}:${key}` : null;
  });

  protected pick(item: HubSideItem): void {
    if (item.link) return;
    void this.router.navigate([], { relativeTo: this.route, queryParams: item.query });
  }

  constructor() {
    if (this.page()?.layout === 'catalog') void import('./report-catalog').then((m) => this.catalogComponent.set(m.ReportCatalog));
    for (const t of this.page()?.tabs ?? []) {
      const load = this.data.sideEntries?.[t.id];
      if (!load || !tabAllowed(t, this.has)) continue;
      load().then(
        (list) => this.entries.update((e) => ({ ...e, [t.id]: list })),
        () => this.entriesFailed.set(true),
      );
    }
    effect(() => {
      const page = this.page();
      const tab = this.activeTab();
      if (!page || !tab) return;
      const requested = this.requested();
      // N3: a URL naming a tab whose old screen the caller may not open is refused exactly as its old route was.
      const named = requested === null ? null : page.tabs.find((t) => t.id === requested);
      if (named && !tabAllowed(named, this.has)) {
        void this.router.navigateByUrl('/not-authorized', { replaceUrl: true });
        return;
      }
      // An unknown tab id (or, on a `tabFromPath` page, none - its bare path): settle the URL on the tab actually shown.
      if (requested === null ? !!page.tabFromPath : requested !== tab.id) {
        if (page.tabFromPath) void this.router.navigate([page.path, tab.id], { queryParamsHandling: 'merge', replaceUrl: true });
        else {
          // K-R5: a merged tab keeps the old tab id as its `part`, so an old link still lands on the same list inside it.
          const part = requested !== null && page.tabAliases?.[requested] === tab.id ? { part: requested } : {};
          this.router.navigate([], { relativeTo: this.route, queryParams: { [page.tabParam]: tab.id, ...part }, queryParamsHandling: 'merge', replaceUrl: true });
        }
      }
      // UIA-R: the catalog loads no report screen; one loads when a report (`r`) is opened.
      if (page.layout === 'catalog' && !this.sideKey()) return;
      if (this.loadedFor === tab.id) return;
      this.loadedFor = tab.id;
      const loader = this.data.loaders[tab.id];
      this.component.set(null);
      loader?.().then((c) => {
        if (this.loadedFor === tab.id) this.component.set(c);
      });
    });
  }

  /** D4: a «جديد» link to the tab already shown re-creates its screen, which then opens its form (`?new=1`). */
  private readonly newRequest = toSignal(this.route.queryParamMap.pipe(map((q) => q.get('new'))), {
    initialValue: this.route.snapshot.queryParamMap.get('new'),
  });
  private readonly reopenOnNew = effect(() => {
    if (this.newRequest() !== '1') return;
    const tab = this.activeTab();
    untracked(() => {
      const c = this.component();
      if (!c || !tab || this.loadedFor !== tab.id) return;
      this.component.set(null);
      queueMicrotask(() => {
        if (this.loadedFor === tab.id) this.component.set(c);
      });
    });
  });

  protected select(id: string): void {
    const page = this.page();
    // On a sub-screen the strip's active tab is its parent: picking it goes back to the parent itself.
    if (!page || id === this.activeTab()?.id) return;
    this.router.navigate([], { relativeTo: this.route, queryParams: { [page.tabParam]: id } });
  }
}
