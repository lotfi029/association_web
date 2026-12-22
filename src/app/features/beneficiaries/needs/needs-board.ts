import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, debounceTime, forkJoin, map, of, switchMap, tap } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import type { NeedBoardFilter, NeedDto, NeedFacets, NeedKind, NeedPriority, NeedStatus, NeedTag } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsAttentionList, type AttentionItem } from '@ui/attention-list/attention-list';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPager } from '@ui/pager/pager';
import { enumLabel } from '@util/enum-labels';
import { totalCount } from '@util/server-paging';
import { bulkActions, documentLink, moneyNeedsOnly } from './need-actions';
import { NeedPressRunner } from './need-press';
import { NeedWindow } from './need-window';
import { NeedsTable } from './needs-table';

interface BoardPage {
  readonly rows: readonly NeedDto[];
  readonly total: number;
  readonly facets: NeedFacets | null;
  readonly band: readonly NeedDto[];
  readonly bandTotal: number;
  readonly failed: boolean;
}

const EMPTY: BoardPage = { rows: [], total: 0, facets: null, band: [], bandTotal: 0, failed: false };

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUSES: readonly NeedStatus[] = ['Draft', 'Completed', 'Cancelled', 'Reversed', 'Returned'];
const TAGS: readonly NeedTag[] = ['Available', 'Unavailable', 'Buying', 'Incomplete', 'AwaitingCompletion'];
const KINDS: readonly (NeedKind | 'Inventory')[] = ['Inventory', 'Issue', 'Lending', 'Finance'];
const PRIORITIES: readonly NeedPriority[] = ['Urgent', 'Normal'];

/** One query parameter per filter (the API takes one value each); unknown values are dropped. */
function pick<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

/**
 * NWF N5 slice B (05 `needs-board`, 01-product «صفحة الاحتياجات»): every family's needs on one page.
 * - The tiles (`GET /api/needs/facets`: مسودة · متاح الآن · غير متاح · قيد الشراء · مكتمل هذا الشهر) and the
 *   «أصبح متاحًا» band (`GET /api/needs/became-available`, the sidebar badge `needsAvailable` reads its count).
 * - The filters - status and tag chips, kind, priority, search - live in the URL (`status`, `tag`, `kind`, `priority`,
 *   `q`), one value each as the API takes them; a change goes back to page 1. The list and the facets are asked together
 *   (forkJoin), 250 ms after the last change, a stale pair cancelled.
 * - The table is the shared `needs-table` with the «المتاح» column and the row's one button (gated like its route);
 *   the bulk bar offers «تنفيذ» / «شراء» when one selected row allows it. A press opens the confirmation window and
 *   keeps each refused need's server sentence under its row; the page shows «جارٍ التحديث» while it re-reads.
 * - A row opens the need window (`?open=<id>`).
 * A medical need never reaches a caller without `Members.Health`: the server leaves it out of the list, the counts and
 * the band.
 */
@Component({
  selector: 'app-needs-board-page',
  imports: [AmsAttentionList, AmsButton, AmsCard, AmsEmpty, AmsKpiRow, AmsPager, NeedWindow, NeedsTable],
  template: `
    <div class="pagehead">
      <div>
        <h1>الاحتياجات</h1>
        <p>
          @if (moneyOnly()) {
            الاحتياجات المالية لكل الأسر: ما يمكن صرفه الآن، وما ينتظر إكمال البيانات.
          } @else {
            احتياجات كل الأسر في مكان واحد: ما يمكن تنفيذه الآن، وما ينتظر الشراء أو إكمال البيانات.
          }
        </p>
      </div>
    </div>

    <ams-kpi-row [items]="kpis()" label="مؤشرات الاحتياجات" data-testid="needs-kpis" />

    @if (data().band.length) {
      <ams-card class="band" data-testid="needs-band">
        <h2 class="band__title">
          أصبح متاحًا <span class="band__n" dir="ltr">{{ data().bandTotal }}</span>
        </h2>
        <ams-attention-list [items]="bandItems()" />
        @if (data().bandTotal > data().band.length) {
          <button type="button" class="linklike" (click)="pickTag('Available')" data-testid="needs-band-all">عرض الكل</button>
        }
      </ams-card>
    }

    <ams-card class="board" [flush]="true">
      <div class="toolbar">
        <input
          class="ams-field toolbar__search"
          aria-label="بحث"
          placeholder="ابحث برقم الاحتياج أو اسم الأسرة أو رقمها أو اسم الفرد"
          maxlength="100"
          [value]="searchText()"
          (input)="typed(inputValue($event))"
          data-testid="needs-search"
        />
        @if (!moneyOnly()) {
          <select class="ams-field toolbar__select" aria-label="النوع" [value]="kind() ?? ''" (change)="setParam('kind', inputValue($event))" data-testid="needs-kind">
            <option value="">كل الأنواع</option>
            @for (k of kinds; track k) {
              <option [value]="k">{{ kindLabel(k) }}</option>
            }
          </select>
        }
        <select class="ams-field toolbar__select" aria-label="الأولوية" [value]="priority() ?? ''" (change)="setParam('priority', inputValue($event))" data-testid="needs-priority">
          <option value="">كل الأولويات</option>
          @for (p of priorities; track p) {
            <option [value]="p">{{ priorityLabel(p) }}</option>
          }
        </select>
      </div>

      <div class="chips" role="group" aria-label="الحالة">
        <button type="button" class="chip" [class.is-on]="!status()" [attr.aria-pressed]="!status()" (click)="setParam('status', '')" data-testid="needs-status-all">
          الكل <span class="chip__n" dir="ltr">{{ facets()?.total ?? '—' }}</span>
        </button>
        @for (s of statuses; track s) {
          <button type="button" class="chip" [class.is-on]="status() === s" [attr.aria-pressed]="status() === s" (click)="setParam('status', s)" [attr.data-testid]="'needs-status-' + s">
            {{ statusLabel(s) }} <span class="chip__n" dir="ltr">{{ facets()?.byStatus?.[s] ?? '—' }}</span>
          </button>
        }
      </div>
      <div class="chips" role="group" aria-label="متابعة المسودات">
        @for (t of tags(); track t) {
          <button type="button" class="chip" [class.is-on]="tag() === t" [attr.aria-pressed]="tag() === t" (click)="pickTag(tag() === t ? null : t)" [attr.data-testid]="'needs-tag-' + t">
            {{ tagLabel(t) }} <span class="chip__n" dir="ltr">{{ tagCount(t) }}</span>
          </button>
        }
        @if (familyId()) {
          <button type="button" class="chip is-on" (click)="setParam('family', null)" data-testid="needs-family-chip">
            {{ data().rows[0]?.familyNameAr ?? 'أسرة واحدة' }} ×
          </button>
        }
        <span class="chips__count" data-testid="needs-count">
          @if (refreshing()) {
            <span class="muted" data-testid="needs-refreshing">جارٍ التحديث…</span>
          } @else {
            <span dir="ltr">{{ data().total }}</span> احتياج
          }
        </span>
      </div>

      @if (loading() && !data().rows.length) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (data().failed) {
        <p class="muted" role="alert">
          تعذّر تحميل الاحتياجات.
          <button type="button" class="linklike" (click)="reload()">إعادة المحاولة</button>
        </p>
      } @else {
        <app-needs-table
          [needs]="data().rows"
          scope="page"
          [selectable]="selectable()"
          [(selectedIds)]="selected"
          [refusals]="refusals()"
          [busy]="press.busy()"
          (opened)="drawer.open($event.id)"
          [canUpdate]="canUpdate()"
          [showFree]="!moneyOnly()"
          (completeRequested)="openFamily($event)"
          (pressRequested)="runPress($event.mode, [$event.need])"
          (documentRequested)="openDocument($event)"
        >
          <div amsTableBulkActions class="bulk">
            @if (bulk().execute) {
              <ams-button variant="primary" size="sm" [disabled]="press.busy()" (click)="runPress('execute', selectedRows())" data-testid="needs-bulk-execute">تنفيذ</ams-button>
            }
            @if (bulk().buy) {
              <ams-button variant="secondary" size="sm" [disabled]="press.busy()" (click)="runPress('buy', selectedRows())" data-testid="needs-bulk-buy">شراء</ams-button>
            }
            @if (!bulk().execute && !bulk().buy) {
              <small class="muted">لا إجراء واحد يصلح لكل المحدد.</small>
            }
          </div>
          <div amsTableEmpty>
            <ams-empty message="لا توجد احتياجات بهذه الفلاتر." />
          </div>
        </app-needs-table>
        @if (data().total > paging.pageSize()) {
          <ams-pager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="data().total" (pageChanged)="paging.changed($event)" />
        }
      }
    </ams-card>

    <app-need-window #win [needId]="drawer.id()" (closed)="drawer.close()" (changed)="reload()" (deleted)="onDeleted()" (editRequested)="openFamily($event)" (expenseRequested)="openExpense(win.familyId(), $event)" />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--s4);
      min-width: 0;
    }
    .band__title {
      display: flex;
      align-items: center;
      gap: var(--s2);
      margin: 0 0 var(--s2);
      font-size: var(--fs-card);
    }
    .band__n {
      padding: 0 var(--s2);
      border-radius: var(--r-pill);
      background: var(--accent-bg);
      color: var(--accent-fg);
      font-size: var(--fs-sm);
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s2);
      padding: var(--s3) var(--s4);
    }
    .toolbar__search {
      flex: 1 1 18rem;
      min-width: 0;
    }
    .toolbar__select {
      flex: 0 1 12rem;
    }
    .chips {
      display: flex;
      align-items: center;
      gap: var(--s2);
      padding: 0 var(--s4) var(--s3);
      overflow-x: auto;
      scrollbar-width: none;
    }
    .chips__count {
      margin-inline-start: auto;
      flex: none;
      color: var(--text-3);
      font-size: var(--fs-sm);
    }
    .chip {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: var(--s1);
      height: 32px;
      padding: 0 var(--s3);
      border: 1px solid var(--border);
      border-radius: var(--r-pill);
      background: var(--surface);
      color: var(--text-2);
      font: inherit;
      font-size: var(--fs-sm);
      cursor: pointer;
    }
    .chip.is-on {
      border-color: var(--accent-bd);
      background: var(--accent-bg);
      color: var(--accent-fg);
    }
    .chip__n {
      font-family: var(--font-num);
    }
    .loading {
      padding: var(--s6);
      text-align: center;
      color: var(--text-3);
    }
    .bulk {
      display: inline-flex;
      align-items: center;
      gap: var(--s2);
    }
  `,
})
export class NeedsBoardPage {
  private readonly api = inject(NeedsApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly press = inject(NeedPressRunner);
  protected readonly drawer = drawerParam();

  protected readonly statuses = STATUSES;
  /** Finance staff (`Beneficiaries.Needs.ViewMoney` alone): the server sends money needs only, so the stock tiles, tags,
   * column and band have nothing to show and are not asked for. */
  protected readonly moneyOnly = computed(() => moneyNeedsOnly((p) => this.permissions.has(p)));
  protected readonly tags = computed(() => (this.moneyOnly() ? TAGS.filter((t) => t === 'Incomplete' || t === 'AwaitingCompletion') : TAGS));
  protected readonly kinds = KINDS;
  protected readonly priorities = PRIORITIES;

  // ─── the filters (URL) ──────────────────────────────────────────────────────────────────────────────────────────
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  protected readonly status = computed(() => pick(this.query().get('status'), STATUSES));
  protected readonly tag = computed(() => pick(this.query().get('tag'), TAGS));
  protected readonly kind = computed(() => pick(this.query().get('kind'), KINDS));
  protected readonly priority = computed(() => pick(this.query().get('priority'), PRIORITIES));
  /** `?family=<id>` («عرض في صفحة الاحتياجات» from a family's tab). */
  protected readonly familyId = computed(() => {
    const v = this.query().get('family');
    return v && GUID.test(v) ? v : null;
  });
  private readonly search = computed(() => (this.query().get('q') ?? '').trim().slice(0, 100) || null);
  protected readonly searchText = signal(this.route.snapshot.queryParamMap.get('q') ?? '');
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  /** The list's filters (the facets drop status and tag on the server). A tag implies Draft. */
  private readonly filter = computed<NeedBoardFilter>(() => ({
    familyId: this.familyId(),
    status: this.tag() ? 'Draft' : this.status(),
    tag: this.tag(),
    kind: this.kind(),
    priority: this.priority(),
    search: this.search(),
  }));

  /** The list's last whole count (the pager brings a URL page past the end back). */
  private readonly lastTotal = signal(0);
  protected readonly paging = new PagingQuery(() => this.filter(), { total: () => this.lastTotal() });

  protected setParam(name: 'status' | 'tag' | 'kind' | 'priority' | 'q' | 'family', value: string | null): void {
    const queryParams: Record<string, string | null> = { [name]: value || null, page: null };
    if (name === 'status' && value && value !== 'Draft') queryParams['tag'] = null;
    void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** The text of an `<input>` / `<select>` event (no `$any` in NWF templates, ds-gate). */
  protected inputValue(e: Event): string {
    const t = e.target;
    return t instanceof HTMLInputElement || t instanceof HTMLSelectElement ? t.value : '';
  }

  protected pickTag(t: NeedTag | null): void {
    this.setParam('tag', t);
  }

  protected typed(value: string): void {
    this.searchText.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.setParam('q', value.trim()), 300);
  }

  // ─── the list + facets + band, asked together ───────────────────────────────────────────────────────────────────
  private readonly tick = signal(0);
  protected readonly loading = signal(true);
  /** A re-read after a press or a write (the rows stay while it runs). */
  protected readonly refreshing = signal(false);
  private readonly ask = computed((): { filter: NeedBoardFilter; page: number; size: number; tick: number } => ({ filter: this.filter(), page: this.paging.page() - 1, size: this.paging.pageSize(), tick: this.tick() }));

  protected readonly data = toSignal<BoardPage, BoardPage>(
    toObservable(this.ask).pipe(
      debounceTime(250),
      tap(() => this.loading.set(true)),
      switchMap(({ filter, page, size }) =>
        forkJoin({
          list: this.api.board(filter, page, size),
          facets: this.api.facets({ familyId: filter.familyId, kind: filter.kind, priority: filter.priority, search: filter.search }).pipe(catchError(() => of(null))),
          band: this.moneyOnly() ? of(null) : this.api.becameAvailable(0, 5).pipe(catchError(() => of(null))),
        }).pipe(
          map(({ list, facets, band }): BoardPage => {
            const rows = list.body ?? [];
            const bandRows = band?.body ?? [];
            return { rows, total: totalCount(list.headers, rows.length), facets, band: bandRows, bandTotal: band ? totalCount(band.headers, bandRows.length) : 0, failed: false };
          }),
          catchError(() => of<BoardPage>({ ...EMPTY, failed: true })),
        ),
      ),
      tap((d) => {
        this.lastTotal.set(d.total);
        this.loading.set(false);
        this.refreshing.set(false);
      }),
    ),
    { initialValue: EMPTY },
  );
  protected readonly facets = computed(() => this.data().facets);

  protected reload(): void {
    this.refreshing.set(true);
    this.tick.update((n) => n + 1);
  }

  protected onDeleted(): void {
    this.drawer.close();
    this.reload();
  }

  // ─── tiles and band ─────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const f = this.facets();
    const n = (v: number | undefined): string => (v === undefined ? '—' : String(v));
    if (this.moneyOnly()) {
      return [
        { key: 'draft', label: 'مسودة', value: n(f?.byStatus.Draft) },
        { key: 'incomplete', label: 'بيانات ناقصة', value: n(f?.incomplete), tone: f && f.incomplete > 0 ? 'warn' : null },
        { key: 'completed', label: 'مكتمل هذا الشهر', value: n(f?.completedThisMonth) },
      ];
    }
    return [
      { key: 'draft', label: 'مسودة', value: n(f?.byStatus.Draft) },
      { key: 'available', label: 'متاح الآن', value: n(f?.available), tone: f && f.available > 0 ? 'accent' : null },
      { key: 'unavailable', label: 'غير متاح', value: n(f?.unavailable), tone: f && f.unavailable > 0 ? 'warn' : null },
      { key: 'buying', label: 'قيد الشراء', value: n(f?.buying) },
      { key: 'completed', label: 'مكتمل هذا الشهر', value: n(f?.completedThisMonth) },
    ];
  });

  protected readonly bandItems = computed<readonly AttentionItem[]>(() =>
    this.data().band.map((n) => ({
      id: n.id,
      icon: 'package',
      title: `${n.familyNameAr} · ${n.itemNameAr ?? '—'}`,
      meta: `${n.number} · ${n.beneficiaryNameAr ? `لـ ${n.beneficiaryNameAr}` : 'للأسرة كلها'}`,
      tag: 'متاح',
      tagTone: 'success',
      link: '/beneficiaries/needs',
      linkQuery: { ...this.keptQuery(), open: n.id },
      linkLabel: 'عرض',
    })),
  );

  private keptQuery(): Record<string, string> {
    const q = this.query();
    const out: Record<string, string> = {};
    for (const k of q.keys) if (k !== 'open') out[k] = q.get(k) ?? '';
    return out;
  }

  protected tagCount(t: NeedTag): number | string {
    const f = this.facets();
    if (!f) return '—';
    switch (t) {
      case 'Available':
        return f.available;
      case 'Unavailable':
        return f.unavailable;
      case 'Buying':
        return f.buying;
      case 'Incomplete':
        return f.incomplete;
      case 'AwaitingCompletion':
        return f.awaitingCompletion;
      default:
        return '—';
    }
  }

  protected statusLabel(s: string): string {
    return enumLabel('needStatus', s);
  }
  protected tagLabel(t: string): string {
    return enumLabel('needTag', t);
  }
  protected kindLabel(k: string): string {
    return k === 'Inventory' ? 'مخزني (صرف أو إعارة)' : enumLabel('needKind', k);
  }
  protected priorityLabel(p: string): string {
    return enumLabel('needPriority', p);
  }

  // ─── selection and presses ──────────────────────────────────────────────────────────────────────────────────────
  private readonly has = (p: string): boolean => this.permissions.has(p);
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly selectedRows = computed(() => this.data().rows.filter((n) => this.selected().has(n.id)));
  protected readonly bulk = computed(() => bulkActions(this.selectedRows(), this.has));
  /** The bulk bar only when the caller may press anything at all. */
  protected readonly selectable = computed(() =>
    ['Inventory.StockEntries.Create', 'Inventory.Lending.Manage', 'Inventory.PurchaseOrders.Manage', 'Finance.Transactions.Create'].some((p) => this.has(p)),
  );
  protected readonly refusals = signal<Readonly<Record<string, string>>>({});

  protected async runPress(mode: 'execute' | 'buy', needs: readonly NeedDto[]): Promise<void> {
    if (!needs.length) return;
    try {
      const r = await this.press.run(mode, needs);
      if (!r) return;
      this.refusals.set(r.refused);
      this.selected.set(new Set(Object.keys(r.refused)));
    } catch (e: unknown) {
      this.refusals.set(Object.fromEntries(needs.map((n) => [n.id, e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.'])));
    }
    this.reload();
  }

  protected openDocument(n: NeedDto): void {
    const link = documentLink(n.completedByDocType, n.completedByDocId, this.has);
    if (link) void this.router.navigate([link.path], { queryParams: link.query ?? {} });
  }

  /** «تعديل» from the window: needs are edited on their family's tab (the create window needs the family's people). */
  protected openFamily(n: NeedDto): void {
    void this.router.navigate(['/beneficiaries', n.familyId, 'needs'], { queryParams: { open: n.id } });
  }

  /** «من المصروف»: the family's money tab with the expense window. */
  protected openExpense(familyId: string | null, lineId: string): void {
    if (familyId) void this.router.navigate(['/beneficiaries', familyId, 'money'], { queryParams: { expense: lineId } });
  }

  protected readonly canUpdate = computed(() => this.has(BeneficiariesPermissions.Beneficiaries.Update));
}
