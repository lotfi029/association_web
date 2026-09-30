import { NgComponentOutlet } from '@angular/common';
import { Component, computed, effect, inject, signal, Type } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { IA_PAGES, IaPage, resolveTab, tabAllowed } from '@core/nav/ia';
import { AmsPageHeader } from '@ui/page-header/page-header';
import { AmsTabs, TabItem } from '@ui/tabs/tabs';

/** Route data of a hub page: the IA page id and, per tab id, the lazy loader of the screen that tab hosts. */
export interface HubRouteData {
  readonly pageId: string;
  readonly loaders: Readonly<Record<string, () => Promise<Type<unknown>>>>;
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
  imports: [NgComponentOutlet, AmsPageHeader, AmsTabs],
  template: `
    @if (page(); as p) {
      <div class="hub" [attr.data-page-id]="p.id" [attr.data-tab-id]="activeTab()?.id ?? null">
        @if (multi()) {
          <ams-page-header [heading]="p.title ?? p.label" [subheading]="p.subtitle ?? ''" />
          <ams-tabs label="تبويبات الصفحة" [tabs]="tabItems()" [active]="activeTab()?.id ?? ''" [panels]="true" (activeChange)="select($event)" />
        }
        @if (component(); as c) {
          <div
            class="hub__panel"
            [class.hub__panel--tabbed]="multi()"
            [attr.role]="multi() ? 'tabpanel' : null"
            [attr.id]="multi() ? 'tabpanel-' + activeTab()?.id : null"
          >
            <ng-container *ngComponentOutlet="c" />
          </div>
        }
      </div>
    }
  `,
  styleUrl: './hub-page.scss',
  host: { style: 'display: contents' },
})
export class HubPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly badges = inject(NavBadgeService);

  private readonly data = this.route.snapshot.data as HubRouteData;
  protected readonly page = signal<IaPage | null>(IA_PAGES.find((p) => p.id === this.data.pageId) ?? null);
  protected readonly multi = computed(() => (this.page()?.tabs.length ?? 0) > 1);

  private readonly requested = toSignal(this.route.queryParamMap.pipe(map((q) => q.get(this.page()?.tabParam ?? 'tab'))), {
    initialValue: this.route.snapshot.queryParamMap.get(this.page()?.tabParam ?? 'tab'),
  });

  private readonly has = (p: string) => this.permissions.has(p);

  protected readonly activeTab = computed(() => {
    const page = this.page();
    return page ? resolveTab(page, this.requested(), this.has) : null;
  });

  protected readonly tabItems = computed<readonly TabItem[]>(() =>
    (this.page()?.tabs ?? [])
      .filter((t) => tabAllowed(t, this.has))
      .map((t) => {
        const counts = (t.badgeKeys ?? []).map((k) => this.badges.count(k)).filter((n): n is number => n !== null);
        const total = counts.reduce((a, b) => a + b, 0);
        return { id: t.id, label: t.label, count: total > 0 ? total : null };
      }),
  );

  protected readonly component = signal<Type<unknown> | null>(null);
  private loadedFor: string | null = null;

  constructor() {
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
      // An unknown tab id: settle the URL on the tab actually shown.
      if (requested !== null && requested !== tab.id) {
        this.router.navigate([], { relativeTo: this.route, queryParams: { [page.tabParam]: tab.id }, queryParamsHandling: 'merge', replaceUrl: true });
      }
      if (this.loadedFor === tab.id) return;
      this.loadedFor = tab.id;
      const loader = this.data.loaders[tab.id];
      this.component.set(null);
      loader?.().then((c) => {
        if (this.loadedFor === tab.id) this.component.set(c);
      });
    });
  }

  protected select(id: string): void {
    const page = this.page();
    if (!page || id === this.activeTab()?.id) return;
    this.router.navigate([], { relativeTo: this.route, queryParams: { [page.tabParam]: id } });
  }
}
