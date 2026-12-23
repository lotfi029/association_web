import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, debounceTime, forkJoin, map, of, switchMap, tap } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import type { NeedBoardFilter, NeedDto, NeedFacets, NeedKind, NeedPriority, NeedStatus, NeedTag, NeedTurn } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPager } from '@ui/pager/pager';
import { AmsTabs, type TabItem } from '@ui/tabs/tabs';
import { enumLabel } from '@util/enum-labels';
import { totalCount } from '@util/server-paging';
import { bulkActions, documentLink, mayPress, moneyNeedsOnly } from './need-actions';
import { NeedEditor } from './need-editor';
import { NeedPressRunner } from './need-press';
import { NeedWindow } from './need-window';
import { NeedsTable } from './needs-table';

interface BoardPage {
  readonly rows: readonly NeedDto[];
  readonly total: number;
  readonly facets: NeedFacets | null;
  readonly failed: boolean;
}

const EMPTY: BoardPage = { rows: [], total: 0, facets: null, failed: false };

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUSES: readonly NeedStatus[] = ['Draft', 'Completed', 'Cancelled', 'Reversed', 'Returned'];
const TAGS: readonly NeedTag[] = ['Available', 'Unavailable', 'Buying', 'Incomplete', 'AwaitingCompletion'];
const KINDS: readonly (NeedKind | 'Inventory')[] = ['Inventory', 'Issue', 'Lending', 'Finance'];
const PRIORITIES: readonly NeedPriority[] = ['Urgent', 'Normal'];

type Tab = NeedTurn | 'All';
const TABS: readonly { readonly id: Tab; readonly label: string; readonly empty: string }[] = [
  { id: 'Now', label: 'ما يمكنني تنفيذه الآن', empty: 'لا شيء جاهز للتنفيذ الآن. راجع «يحتاج خطوة مني» أو «بانتظار غيري».' },
  { id: 'Step', label: 'يحتاج خطوة مني', empty: 'لا شيء ينتظر خطوة منك.' },
  { id: 'Other', label: 'بانتظار غيري', empty: 'لا شيء ينتظر غيرك.' },
  { id: 'Done', label: 'منتهية', empty: 'لا توجد احتياجات منتهية.' },
  { id: 'All', label: 'الكل', empty: 'لا توجد احتياجات.' },
];

/** One query parameter per filter (the API takes one value each); unknown values are dropped. */
function pick<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

/**
 * The needs page (association_docs #18, layout A of #20): a work list of every family's needs, opening on what the user can
 * finish now.
 * - The tabs are whose turn a need is (`?turn=`): «ما يمكنني تنفيذه الآن», «يحتاج خطوة مني», «بانتظار غيري», «منتهية» and
 *   «الكل»; the server decides it per user (`NeedDto.turn`) and counts them (`GET /api/needs/facets`, `byTurn`; the
 *   sidebar badge `needsNow` is the first tab's count). Who executes nothing has no first tab.
 * - The filters - kind, priority, search, and under «الكل» one state - live in the URL (`kind`, `priority`, `q`,
 *   `status`, `tag`), one value each as the API takes them; a change goes back to page 1. The list and the counts are
 *   asked together (forkJoin), 250 ms after the last change, a stale pair cancelled.
 * - The table is the shared `needs-table`: one state and one button a row, gated like its route; the bulk bar offers
 *   «تنفيذ» / «شراء» when one selected row allows it. A press opens the confirmation window and keeps each refused need's
 *   server sentence under its row; the page shows «جارٍ التحديث» while it re-reads.
 * - «احتياج جديد» and «إكمال البيانات» open the create window here; a row opens the need window (`?open=<id>`).
 * A medical need never reaches a caller without `Members.Health`: the server leaves it out of the list and the counts.
 */
@Component({
  selector: 'app-needs-board-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsPager, AmsTabs, NeedEditor, NeedWindow, NeedsTable],
  template: `
    <div class="pagehead">
      <div>
        <h1>الاحتياجات</h1>
        <p>{{ mayExecute() ? 'ابدأ بما يمكنك إنهاؤه الآن.' : 'احتياجات كل الأسر، ومن ينتظره كل احتياج.' }}</p>
      </div>
      @if (canUpdate()) {
        <div class="pagehead__actions">
          <ams-button variant="primary" (click)="editor.add()" data-testid="needs-add">احتياج جديد</ams-button>
        </div>
      }
    </div>

    <ams-tabs label="قائمة العمل" idPrefix="turn-" [tabs]="tabs()" [active]="turn()" (activeChange)="pickTurn($event)" data-testid="needs-turns" />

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
        @if (turn() === 'All') {
          <select class="ams-field toolbar__select" aria-label="الحالة" (change)="pickState(inputValue($event))" data-testid="needs-state">
            <option value="" [selected]="!status() && !tag()">كل الحالات</option>
            @for (s of statuses; track s) {
              <option [value]="s" [selected]="!tag() && status() === s">{{ statusLabel(s) }}</option>
            }
            <optgroup label="المسودات">
              @for (t of tags(); track t) {
                <option [value]="t" [selected]="tag() === t">{{ tagLabel(t) }}</option>
              }
            </optgroup>
          </select>
        }
      </div>

      <div class="chips">
        @if (familyId()) {
          <button type="button" class="chip" (click)="setParam('family', null)" data-testid="needs-family-chip">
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
          (completeRequested)="editor.edit($event)"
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
            <ams-empty [message]="emptyText()" />
          </div>
        </app-needs-table>
        @if (data().total > paging.pageSize()) {
          <ams-pager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="data().total" (pageChanged)="paging.changed($event)" />
        }
      }
    </ams-card>

    <app-need-window #win [needId]="drawer.id()" (closed)="drawer.close()" (changed)="reload()" (deleted)="onDeleted()" (editRequested)="editor.edit($event)" (copyRequested)="editor.copy($event)" (expenseRequested)="openExpense(win.familyId(), $event)" />
    <app-need-editor #editor (saved)="onSaved($event?.id ?? null, win)" />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--s4);
      min-width: 0;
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
      height: 32px;
      padding: 0 var(--s3);
      border: 1px solid var(--accent-bd);
      border-radius: var(--r-pill);
      background: var(--accent-bg);
      color: var(--accent-fg);
      font: inherit;
      font-size: var(--fs-sm);
      cursor: pointer;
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
  /** Finance staff (`Beneficiaries.Needs.ViewMoney` alone): the server sends money needs only, so the stock
   * filters have nothing to show. */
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

  // ─── the work list's tabs (`?turn=`) ────────────────────────────────────────────────────────────────────────────
  private readonly has = (p: string): boolean => this.permissions.has(p);
  protected readonly mayExecute = computed(() => (['issue', 'lend', 'spend'] as const).some((k) => mayPress(k, this.has)));
  protected readonly canUpdate = computed(() => this.has(BeneficiariesPermissions.Beneficiaries.Update));
  /** The page opens on what the user can finish now; who executes nothing starts at the next tab that concerns them. */
  protected readonly turn = computed<Tab>(() => {
    const asked = pick(this.query().get('turn'), TABS.map((t) => t.id));
    if (asked) return asked;
    if (this.status() || this.tag()) return 'All';
    if (this.mayExecute()) return 'Now';
    return this.canUpdate() ? 'Step' : 'Other';
  });
  protected readonly tabs = computed<readonly TabItem[]>(() => {
    const f = this.facets();
    return TABS.filter((t) => t.id !== 'Now' || this.mayExecute()).map((t) => ({ id: t.id, label: t.label, count: !f ? null : t.id === 'All' ? f.total : f.byTurn[t.id] }));
  });
  protected readonly emptyText = computed(() =>
    this.search() || this.kind() || this.priority() || this.status() || this.tag() ? 'لا توجد احتياجات بهذه الفلاتر.' : (TABS.find((t) => t.id === this.turn())?.empty ?? ''),
  );

  protected pickTurn(id: string): void {
    this.selected.set(new Set());
    this.refusals.set({});
    void this.router.navigate([], { relativeTo: this.route, queryParams: { turn: id, status: null, tag: null, page: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** One choice of state under «الكل»: a status, or a Draft's tag. */
  protected pickState(value: string): void {
    const tag = pick(value, TAGS);
    void this.router.navigate([], { relativeTo: this.route, queryParams: { turn: 'All', status: tag ? null : pick(value, STATUSES), tag, page: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** The list's filters (the facets drop status, tag and turn on the server). A tag implies Draft. */
  private readonly filter = computed<NeedBoardFilter>(() => ({
    familyId: this.familyId(),
    turn: this.turn() === 'All' ? null : (this.turn() as NeedTurn),
    status: this.turn() !== 'All' ? null : this.tag() ? 'Draft' : this.status(),
    tag: this.turn() === 'All' ? this.tag() : null,
    kind: this.kind(),
    priority: this.priority(),
    search: this.search(),
  }));

  /** The list's last whole count (the pager brings a URL page past the end back). */
  private readonly lastTotal = signal(0);
  protected readonly paging = new PagingQuery(() => this.filter(), { total: () => this.lastTotal() });

  protected setParam(name: 'kind' | 'priority' | 'q' | 'family', value: string | null): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { [name]: value || null, page: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** The text of an `<input>` / `<select>` event (no `$any` in NWF templates, ds-gate). */
  protected inputValue(e: Event): string {
    const t = e.target;
    return t instanceof HTMLInputElement || t instanceof HTMLSelectElement ? t.value : '';
  }

  protected typed(value: string): void {
    this.searchText.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.setParam('q', value.trim()), 300);
  }

  // ─── the list + facets, asked together ───────────────────────────────────────────────────────────────────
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
        }).pipe(
          map(({ list, facets }): BoardPage => {
            const rows = list.body ?? [];
            return { rows, total: totalCount(list.headers, rows.length), facets, failed: false };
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
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly selectedRows = computed(() => this.data().rows.filter((n) => this.selected().has(n.id)));
  protected readonly bulk = computed(() => bulkActions(this.selectedRows(), this.has));
  /** The bulk bar only when the caller may press anything at all. */
  protected readonly selectable = computed(() =>
    ['Inventory.StockEntries.Create', 'Inventory.Lending.Manage', 'Inventory.PurchaseOrders.Manage', 'Finance.Transactions.Create'].some((p) => this.has(p)),
  );
  protected readonly refusals = signal<Readonly<Record<string, string>>>({});

  private late: ReturnType<typeof setTimeout> | undefined;
  private readonly stop = inject(DestroyRef).onDestroy(() => clearTimeout(this.late));

  protected async runPress(mode: 'execute' | 'buy', needs: readonly NeedDto[]): Promise<void> {
    if (!needs.length) return;
    try {
      const r = await this.press.run(mode, needs);
      if (!r) return;
      this.refusals.set(r.refused);
      this.selected.set(new Set(Object.keys(r.refused)));
      // A need closes a moment after its document (the outbox), so the list is read once more.
      clearTimeout(this.late);
      this.late = setTimeout(() => this.reload(), 2000);
    } catch (e: unknown) {
      this.refusals.set(Object.fromEntries(needs.map((n) => [n.id, e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.'])));
    }
    this.reload();
  }

  protected openDocument(n: NeedDto): void {
    const link = documentLink(n.completedByDocType, n.completedByDocId, this.has);
    if (link) void this.router.navigate([link.path], { queryParams: link.query ?? {} });
  }

  /** After a new need or an edit made here: the list, and the need's window when one is shown or just made. */
  protected onSaved(createdId: string | null, win: NeedWindow): void {
    this.reload();
    win.reload();
    if (createdId) this.drawer.open(createdId);
  }

  /** «من المصروف»: the family's money tab with the expense window. */
  protected openExpense(familyId: string | null, lineId: string): void {
    if (familyId) void this.router.navigate(['/beneficiaries', familyId, 'money'], { queryParams: { expense: lineId } });
  }
}
