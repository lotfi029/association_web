import { NgComponentOutlet } from '@angular/common';
import { Component, computed, inject, signal, Type } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { IA_PAGES, tabAllowed } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsIcon } from '@ui/icon/icon';
import { safeHttpResource } from '@util/safe-resource';

/** Route data of a detail page: the record's kind, the list it belongs to (its guard and the breadcrumb), how to read
 * its number, and the drawer (lazy, app-root supplies it) that renders the record — with the name of its id input. */
export interface DetailRouteData {
  readonly title: string;
  readonly pageId: string;
  readonly tabId: string;
  readonly read: (id: string) => string;
  readonly numberKey: string;
  readonly drawer: () => Promise<Type<unknown>>;
  readonly idInput: string;
  /** The 404 text (R3: a fund-scoped record reads «غير موجود أو خارج صناديقك»). */
  readonly missingText?: string;
}

/**
 * D6/D7 (design v2 «a page with the tabs of today's drawer» — KitPlan, the order page, FinSponsorship): one record of a
 * list as a page — the breadcrumb back to the list tab, the kind and the record's number, then that list's drawer
 * rendered inline (`amsDrawerPage`), every tab, status flow and action unchanged. Guarded like the list tab (a caller
 * without it → /not-authorized); a record the API refuses reads «غير موجود أو خارج نطاقك».
 */
@Component({
  selector: 'app-detail-page',
  imports: [NgComponentOutlet, RouterLink, AmsDrawerPage, AmsIcon],
  template: `
    @if (back(); as b) {
      <nav class="crumbs" aria-label="مسار التنقل">
        <a [routerLink]="b.path" [queryParams]="b.query">{{ b.label }}</a>
        <ams-icon name="chevronL" [size]="14" />
      </nav>
    }
    @if (notFound()) {
      <div class="missing" role="status">{{ data.missingText ?? 'غير موجود أو خارج نطاقك.' }}</div>
    } @else {
      <header class="head" data-testid="detail-page">
        <h1>{{ data.title }}</h1>
        @if (number(); as n) {
          <span class="head__number num" dir="ltr">{{ n }}</span>
        }
      </header>
      <div amsDrawerPage>
        @if (component(); as c) {
          <ng-container *ngComponentOutlet="c; inputs: inputs()" />
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--s5);
    }
    .crumbs {
      display: flex;
      align-items: center;
      gap: var(--s1);
      font-size: var(--fs-sm);
    }
    .crumbs a {
      color: var(--text-2);
      text-decoration: none;
    }
    .crumbs a:hover {
      color: var(--accent-fg);
    }
    .head {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: var(--s3);
    }
    .head h1 {
      font-size: var(--fs-page);
      font-weight: 700;
      color: var(--heading);
    }
    .head__number {
      font-size: var(--fs-sm);
      font-weight: 700;
      color: var(--text-2);
      background: var(--muted);
      border: 1px solid var(--border);
      border-radius: var(--r-btn);
      padding: 2px var(--s2);
    }
    .missing {
      padding: var(--s6);
      background: var(--surface);
      border: 1px solid var(--border-card);
      border-radius: var(--r-card);
      color: var(--text-2);
      text-align: center;
    }
  `,
})
export class DetailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  protected readonly data = this.route.snapshot.data as DetailRouteData;

  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
  private readonly list = IA_PAGES.find((p) => p.id === this.data.pageId);
  private readonly listTab = this.list?.tabs.find((t) => t.id === this.data.tabId) ?? null;
  private readonly allowed = !!this.listTab && tabAllowed(this.listTab, (p) => this.permissions.has(p));

  protected readonly back = computed(() =>
    this.list ? { path: this.list.path, query: { [this.list.tabParam]: this.data.tabId }, label: this.listTab?.label ?? this.list.label } : null,
  );

  protected readonly head = safeHttpResource<Record<string, unknown>>(() => {
    const id = this.id();
    return id && this.allowed ? this.data.read(id) : undefined;
  });
  /** R2W2 (C11): `numberKey` may be a dotted path (`loan.number` — the loan detail nests its list row). */
  protected readonly number = computed(() => {
    if (!this.head.hasValue()) return '';
    let value: unknown = this.head.value();
    for (const key of this.data.numberKey.split('.')) value = value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
    return value === undefined || value === null ? '' : String(value);
  });
  protected readonly notFound = computed(() => {
    const e = this.head.error() as { status?: number } | undefined;
    return !!e && (e.status === 404 || e.status === 403);
  });

  protected readonly component = signal<Type<unknown> | null>(null);
  protected readonly inputs = computed(() => ({ [this.data.idInput]: this.id() }));

  constructor() {
    if (!this.allowed) {
      void this.router.navigateByUrl('/not-authorized', { replaceUrl: true });
      return;
    }
    void this.data.drawer().then((c) => this.component.set(c));
  }
}
