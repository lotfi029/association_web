import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal, Type, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { IA_PAGES, tabAllowed } from '@core/nav/ia';
import { Permission } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { AmsDrawerPage } from '@ui/drawer/drawer-page';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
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
  /** SFW: fixed inputs the drawer also needs as a page (the PO drawer's `open` and `side`). */
  readonly inputs?: Readonly<Record<string, unknown>>;
  /** SFW: the record has no read by id — `read()` returns its whole list (no `page`, so every row) and the page picks
   * the row whose `id` matches, handing it to the drawer's `rowInput` (the supplier and warehouse drawers take the row). */
  readonly pick?: { readonly rowInput: string };
  /** SFW: the page's own guard when its list tab's any-of is wider than the record's read (the kitchen PO page: the
   * kitchen tab opens with `Kitchen.Store.View`, which the PO read refuses). Used for the route and for `allowed`. */
  readonly anyOf?: readonly Permission[];
  /** association_docs#254: the page is on the page frame: its title, tabs and buttons stay, and only the record scrolls. */
  readonly frame?: boolean;
}

/**
 * D6/D7 (design v2 «a page with the tabs of today's drawer» — KitPlan, the order page, FinSponsorship): one record of a
 * list as a page — the breadcrumb back to the list tab, the kind and the record's number, then that list's drawer
 * rendered inline (`amsDrawerPage`), every tab, status flow and action unchanged. Guarded like the list tab (a caller
 * without it → /not-authorized); a record the API refuses reads «غير موجود أو خارج نطاقك».
 */
@Component({
  selector: 'app-detail-page',
  imports: [NgComponentOutlet, NgTemplateOutlet, RouterLink, AmsDrawerPage, AmsIcon, AmsPageFrame],
  template: `
    <ng-template #crumbs>
      @if (back(); as b) {
        <nav class="crumbs" aria-label="مسار التنقل">
          <a [routerLink]="b.path" [queryParams]="b.query">{{ b.label }}</a>
          <ams-icon name="chevronL" [size]="14" />
        </nav>
      }
    </ng-template>
    <ng-template #head>
      <header class="head" data-testid="detail-page">
        <h1>{{ data.title }}</h1>
        <!-- R1: the record's number or name, «—» while it loads. -->
        <span class="head__number num" dir="auto" data-testid="detail-number">{{ number() || '—' }}</span>
      </header>
    </ng-template>
    @if (notFound()) {
      <ng-container [ngTemplateOutlet]="crumbs" />
      <div class="missing" role="status">{{ data.missingText ?? 'غير موجود أو خارج نطاقك.' }}</div>
    } @else if (data.frame) {
      <!-- The drawer gives the frame its tabs and buttons; only its content scrolls. -->
      <ams-page-frame>
        <div frameTitle class="top">
          <ng-container [ngTemplateOutlet]="crumbs" />
          <ng-container [ngTemplateOutlet]="head" />
        </div>
        <div amsDrawerPage>
          @if (component(); as c) {
            @if (!data.pick || record()) {
              <ng-container *ngComponentOutlet="c; inputs: inputs()" />
            }
          }
        </div>
      </ams-page-frame>
    } @else {
      <ng-container [ngTemplateOutlet]="crumbs" />
      <ng-container [ngTemplateOutlet]="head" />
      <div amsDrawerPage>
        @if (component(); as c) {
          @if (!data.pick || record()) {
            <ng-container *ngComponentOutlet="c; inputs: inputs()" />
          }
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
    .top {
      display: grid;
      gap: var(--s2);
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
    .head__number.head__number {
      white-space: normal; /* some records have a name here */
      font-size: var(--fs-sm);
      font-weight: 700;
      color: var(--text-2);
      background: var(--muted);
      border: 1px solid var(--border);
      border-radius: var(--r-btn);
      padding: var(--s1) var(--s2);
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
  private readonly allowed = this.data.anyOf
    ? this.data.anyOf.some((p) => this.permissions.has(p))
    : !!this.listTab && tabAllowed(this.listTab, (p) => this.permissions.has(p));

  protected readonly back = computed(() =>
    this.list ? { path: this.list.path, query: { [this.list.tabParam]: this.data.tabId }, label: this.listTab?.label ?? this.list.label } : null,
  );

  private readonly read = safeHttpResource<unknown>(() => {
    const id = this.id();
    return id && this.allowed ? this.data.read(id) : undefined;
  });
  /** The record: the read's body, or with `pick` the list row whose id matches (none → not found). */
  private readonly record = computed<Record<string, unknown> | null>(() => {
    if (!this.read.hasValue()) return null;
    const body = this.read.value();
    if (!this.data.pick) return (body ?? null) as Record<string, unknown> | null;
    const id = this.id();
    return Array.isArray(body) ? ((body as Record<string, unknown>[]).find((r) => r && r['id'] === id) ?? null) : null;
  });
  /** R2W2 (C11): `numberKey` may be a dotted path (`loan.number` — the loan detail nests its list row). */
  protected readonly number = computed(() => {
    let value: unknown = this.record();
    if (!value) return '';
    for (const key of this.data.numberKey.split('.')) value = value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
    return value === undefined || value === null ? '' : String(value);
  });
  protected readonly notFound = computed(() => {
    const e = this.read.error() as { status?: number } | undefined;
    if (e) return e.status === 404 || e.status === 403;
    return !!this.data.pick && this.read.hasValue() && !this.record();
  });

  protected readonly component = signal<Type<unknown> | null>(null);
  private readonly outlet = viewChild(NgComponentOutlet);

  /** For a route with `leaveGuard`: the record's window answers, when it is one that asks. */
  mayLeave(): boolean | Promise<boolean> {
    const record = this.outlet()?.componentInstance as Partial<AsksBeforeLeaving> | null | undefined;
    return record?.mayLeave?.() ?? true;
  }
  protected readonly inputs = computed(() => ({
    ...(this.data.inputs ?? {}),
    [this.data.idInput]: this.id(),
    ...(this.data.pick ? { [this.data.pick.rowInput]: this.record() } : {}),
  }));

  constructor() {
    if (!this.allowed) {
      void this.router.navigateByUrl('/not-authorized', { replaceUrl: true });
      return;
    }
    void this.data.drawer().then((c) => this.component.set(c));
  }
}
