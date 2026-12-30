import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, debounceTime, firstValueFrom, forkJoin, map, type Observable, of, switchMap, tap } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import type { NeedDto, NeedFacets, NeedTurn } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsLoadError } from '@ui/load-state/load-state';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { pageThrough } from '@util/page-through';
import { totalCount } from '@util/server-paging';
import { canExecute, documentLink, mayPress } from './need-actions';
import { NeedEditor } from './need-editor';
import { NeedPressRunner } from './need-press';
import { MAX_PRESS } from './need-press-plan';
import { NeedWindow } from './need-window';
import { executeAllLabel, needsSummary } from './need-words';
import { NeedsTable } from './needs-table';

/** One group's rows as far as they were asked for, and how many the server has. */
interface GroupRows {
  readonly rows: readonly NeedDto[];
  readonly total: number;
  readonly failed: boolean;
}

interface BoardData {
  readonly groups: Readonly<Partial<Record<NeedTurn, GroupRows>>>;
  readonly facets: NeedFacets | null;
}

const EMPTY: BoardData = { groups: {}, facets: null };
const NO_ROWS: GroupRows = { rows: [], total: 0, failed: false };

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rows a group shows first, and how many «عرض المزيد» adds. */
const STEP = 20;

const GROUPS: readonly { readonly id: NeedTurn; readonly title: string; readonly empty: string }[] = [
  { id: 'Now', title: 'جاهزة للتنفيذ', empty: 'لا شيء جاهز للتنفيذ الآن.' },
  { id: 'Step', title: 'ينقصها شيء منك', empty: 'لا شيء ينقصه شيء منك.' },
  { id: 'Other', title: 'عند غيرك', empty: 'لا شيء ينتظر غيرك.' },
  { id: 'Done', title: 'ما انتهى', empty: 'لا توجد احتياجات منتهية.' },
];

const ONE_PAGE: Readonly<Record<NeedTurn, number>> = { Now: 1, Step: 1, Other: 1, Done: 1 };

/**
 * The needs page (BRD, association_docs #35): every family's needs in three groups by whose turn each is for the signed-in
 * user - «جاهزة للتنفيذ», «ينقصها شيء منك», «عند غيرك» - and «عرض ما انتهى» for the finished ones (`?done=1`).
 * - The server decides the turn per user (`NeedDto.turn`) and counts the groups (`GET /api/needs/facets`, `byTurn`; the
 *   sidebar badge `needsNow` is the first group's count). Who executes nothing has no first group.
 * - Each group shows its first 20 rows and «عرض المزيد» asks for 20 more. The groups and the counts are asked together,
 *   250 ms after the last change, a stale answer cancelled. The search (`?q=`) and one family (`?family=`) narrow them all.
 * - The page is `ams-list-frame` with its own cards, one a group, which scroll under the search; the search is its only filter, with no ready lists.
 * - The table is the shared `needs-table`: one state and one button a row, gated like its route. «تنفيذ … معًا» sends every
 *   ready need of the first group, on screen or not (at most `MAX_PRESS`), to the one confirmation, which keeps each
 *   refused need's server sentence under its row.
 * - «احتياج جديد» and «إكمال البيانات» open the form here; a row opens the need window (`?open=<id>`).
 * A medical need never reaches a caller without `Members.Health`: the server leaves it out of the list and the counts.
 */
@Component({
  selector: 'app-needs-board-page',
  imports: [AmsButton, AmsCard, AmsListFrame, AmsLoadError, AmsPageFrame, NeedEditor, NeedWindow, NeedsTable],
  template: `
    <ams-page-frame>
    <ams-list-frame
      heading="الاحتياجات"
      testId="needs"
      searchLabel="بحث"
      searchPlaceholder="ابحث برقم الاحتياج أو اسم الأسرة أو رقمها أو اسم الفرد"
      [searchMax]="100"
      [search]="searchText()"
      [ownCards]="true"
      [loading]="loading()"
      [rowCount]="shown().length"
      (searchTyped)="typed($event)"
    >
      <span listSummary data-testid="needs-summary">
        @if (refreshing()) {
          <span data-testid="needs-refreshing">جارٍ التحديث…</span>
        } @else {
          {{ summary() }}
        }
      </span>
      @if (canUpdate()) {
        <ams-button listCreate variant="primary" (click)="editor.add()" data-testid="needs-add">احتياج جديد</ams-button>
      }
      @if (familyId()) {
        <div listChosen class="chosen">
          <ams-button variant="secondary" (click)="setParam('family', null)" data-testid="needs-family-chip">{{ familyName() }} ×</ams-button>
        </div>
      }

      @for (g of shown(); track g.id) {
        <ams-card [heading]="g.title" [subheading]="g.partial" [flush]="true" [attr.data-testid]="'needs-group-' + g.id">
          @if (g.id === 'Now' && (readyCount() ?? 2) > 1) {
            <div amsCardActions>
              <ams-button variant="primary" [disabled]="press.busy()" [busy]="gathering()" (click)="executeAll()" data-testid="needs-execute-all">{{ executeAllLabel() }}</ams-button>
            </div>
          }
          @if (g.id === 'Now' && gatherFailed(); as why) {
            <ams-load-error [message]="why" hint="" [compact]="true" (retried)="executeAll()" data-testid="needs-execute-failed" />
          }
          @if (g.failed) {
            <ams-load-error message="تعذّر تحميل الاحتياجات." (retried)="reload()" />
          } @else if (!g.rows.length) {
            <p class="group__note">{{ searching() ? 'لا توجد احتياجات بهذا البحث.' : g.empty }}</p>
          } @else {
            <app-needs-table
              [needs]="g.rows"
              scope="page"
              [refusals]="refusals()"
              [busy]="press.busy() || gathering()"
              (opened)="drawer.open($event.id)"
              [canUpdate]="canUpdate()"
              (completeRequested)="editor.edit($event)"
              (pressRequested)="runPress($event.mode, [$event.need])"
              (documentRequested)="openDocument($event)"
            />
            @if (g.total > g.rows.length) {
              <p class="group__more">
                <ams-button variant="ghost" [disabled]="loading()" (click)="more(g.id)" [attr.data-testid]="'needs-more-' + g.id">عرض المزيد</ams-button>
              </p>
            }
          }
        </ams-card>
      }

      <p listPager class="done-toggle">
        <ams-button variant="ghost" (click)="setParam('done', done() ? null : '1')" [expanded]="done()" data-testid="needs-done-toggle">{{ done() ? 'إخفاء ما انتهى' : 'عرض ما انتهى' }}</ams-button>
      </p>
    </ams-list-frame>
    </ams-page-frame>

    <app-need-window #win [needId]="drawer.id()" (closed)="drawer.close()" (changed)="reload()" (deleted)="onDeleted()" (editRequested)="editor.edit($event)" (copyRequested)="editor.copy($event)" (expenseRequested)="openExpense(win.familyId(), $event)" />
    <app-need-editor #editor (saved)="onSaved($event?.id ?? null, win)" />
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .chosen {
      margin-bottom: var(--s3);
    }
    .group__note {
      margin: 0;
      padding: var(--s3) var(--s4) var(--s4);
      color: var(--text-3);
    }
    .group__more {
      margin: 0;
      padding: var(--s2) var(--s4) var(--s3);
    }
    .done-toggle {
      margin: var(--s2) 0 0;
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

  // ─── the filters (URL) ──────────────────────────────────────────────────────────────────────────────────────────
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  /** `?family=<id>` («عرض في صفحة الاحتياجات» from a family's tab). */
  protected readonly familyId = computed(() => {
    const v = this.query().get('family');
    return v && GUID.test(v) ? v : null;
  });
  private readonly search = computed(() => (this.query().get('q') ?? '').trim().slice(0, 100) || null);
  protected readonly searching = computed(() => this.search() !== null);
  protected readonly searchText = signal(this.route.snapshot.queryParamMap.get('q') ?? '');
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  /** «عرض ما انتهى» (`?done=1`). An old link to the finished or the whole list (`?turn=Done`, `?turn=All`, `?status=`)
   * shows it too. */
  protected readonly done = computed(() => {
    const q = this.query();
    return q.get('done') === '1' || q.get('turn') === 'Done' || q.get('turn') === 'All' || q.has('status');
  });

  private readonly has = (p: string): boolean => this.permissions.has(p);
  protected readonly mayExecute = computed(() => (['issue', 'lend', 'spend'] as const).some((k) => mayPress(k, this.has)));
  protected readonly canUpdate = computed(() => this.has(BeneficiariesPermissions.Beneficiaries.Update));
  private readonly turns = computed<readonly NeedTurn[]>(() => GROUPS.map((g) => g.id).filter((id) => (id !== 'Now' || this.mayExecute()) && (id !== 'Done' || this.done())));

  protected setParam(name: 'q' | 'family' | 'done', value: string | null): void {
    this.pages.set(ONE_PAGE);
    this.gatherFailed.set(null);
    // The old list's parameters leave the address with the first change made here.
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { turn: null, status: null, tag: null, kind: null, priority: null, page: null, [name]: value || null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected typed(value: string): void {
    this.searchText.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.setParam('q', value.trim()), 300);
  }

  // ─── the groups + the counts, asked together ────────────────────────────────────────────────────────────────────
  /** How many steps of rows each group has asked for. */
  private readonly pages = signal<Readonly<Record<NeedTurn, number>>>(ONE_PAGE);
  private readonly tick = signal(0);
  protected readonly loading = signal(true);
  /** A re-read after a press or a write (the rows stay while it runs). */
  protected readonly refreshing = signal(false);
  private readonly ask = computed(() => ({ familyId: this.familyId(), search: this.search(), turns: this.turns(), pages: this.pages(), tick: this.tick() }));

  protected readonly data = toSignal<BoardData, BoardData>(
    toObservable(this.ask).pipe(
      debounceTime(250),
      tap(() => this.loading.set(true)),
      switchMap(({ familyId, search, turns, pages }) =>
        forkJoin({
          facets: this.api.facets({ familyId, search }).pipe(catchError(() => of(null))),
          groups: forkJoin(turns.map((turn) => this.group(turn, familyId, search, pages[turn]))),
        }).pipe(map(({ facets, groups }): BoardData => ({ facets, groups: Object.fromEntries(turns.map((turn, i) => [turn, groups[i]])) }))),
      ),
      tap(() => {
        this.loading.set(false);
        this.refreshing.set(false);
      }),
    ),
    { initialValue: EMPTY },
  );

  /** One group's rows: its first `steps` pages of 20, in the server's order. */
  private group(turn: NeedTurn, familyId: string | null, search: string | null, steps: number): Observable<GroupRows> {
    const pages = Array.from({ length: steps }, (_, page) => this.api.board({ familyId, search, turn }, page, STEP));
    return forkJoin(pages).pipe(
      map((answers): GroupRows => {
        const rows = answers.flatMap((a) => a.body ?? []);
        return { rows, total: totalCount(answers[0].headers, rows.length), failed: false };
      }),
      catchError(() => of<GroupRows>({ ...NO_ROWS, failed: true })),
    );
  }

  /** The groups on screen, each with what it shows. Before the first answer there is none. */
  protected readonly shown = computed(() => {
    const groups = this.data().groups;
    return GROUPS.flatMap((g) => {
      const d = groups[g.id];
      return d ? [{ ...g, ...d, partial: d.total > d.rows.length ? `يظهر ${d.rows.length} من ${d.total}` : '' }] : [];
    });
  });
  protected readonly summary = computed(() => {
    const f = this.data().facets;
    return f ? needsSummary(this.mayExecute() ? f.byTurn.Now : 0, f.byTurn.Step) : '';
  });
  protected readonly familyName = computed(() => {
    const groups = this.data().groups;
    return GROUPS.map((g) => groups[g.id]?.rows[0]?.familyNameAr).find((name) => !!name) ?? 'أسرة واحدة';
  });

  protected more(turn: NeedTurn): void {
    this.pages.update((p) => ({ ...p, [turn]: p[turn] + 1 }));
  }

  protected reload(): void {
    this.refreshing.set(true);
    this.tick.update((n) => n + 1);
  }

  protected onDeleted(): void {
    this.drawer.close();
    this.reload();
  }

  // ─── presses ────────────────────────────────────────────────────────────────────────────────────────────────────
  /** The first group's rows on hand that the caller can execute now. */
  protected readonly ready = computed(() => (this.data().groups.Now?.rows ?? []).filter((n) => canExecute(n, this.has)));
  /** How many ready needs there are for the button, or null when only reading them all would tell. The server's total is the
   *  caller's own (the API's `NeedTurns`), and differs from `canExecute` in one case: a money need without an account, for
   *  someone who spends but may not see the accounts. */
  protected readonly readyCount = computed(() => {
    const now = this.data().groups.Now;
    const ready = this.ready().length;
    if (!now || now.total <= now.rows.length) return ready;
    const sure = ready === now.rows.length && (!mayPress('spend', this.has) || this.has(FinancePermissions.Transactions.View));
    return sure ? now.total : null;
  });
  protected readonly executeAllLabel = computed(() => {
    const ready = this.readyCount();
    return executeAllLabel(ready === null ? null : Math.min(ready, MAX_PRESS), ready);
  });
  /** The rest of the first group is being read for «تنفيذ … معًا». */
  protected readonly gathering = signal(false);
  /** Why that read failed (the server's text): nothing was sent. */
  protected readonly gatherFailed = signal<string | null>(null);
  protected readonly refusals = signal<Readonly<Record<string, string>>>({});

  private gone = false;
  private late: ReturnType<typeof setTimeout> | undefined;
  private readonly stop = inject(DestroyRef).onDestroy(() => {
    this.gone = true;
    clearTimeout(this.late);
  });

  /** «تنفيذ … معًا»: reads the ready needs that are not on screen, then opens the one confirmation with all of them (the first
   *  `MAX_PRESS` in the list's order). Nothing opens when the page, its filter or another window moved on meanwhile. */
  protected async executeAll(): Promise<void> {
    this.gatherFailed.set(null);
    const now = this.data().groups.Now;
    if (!now || now.total <= now.rows.length) return this.runPress('execute', this.ready().slice(0, MAX_PRESS));
    this.gathering.set(true);
    const [family, search] = [this.familyId(), this.search()];
    const moved = (): boolean => this.gone || this.familyId() !== family || this.search() !== search;
    let needs: readonly NeedDto[];
    try {
      needs = await this.everyReady();
    } catch (e: unknown) {
      if (!moved()) this.gatherFailed.set(this.messageOf(e));
      return;
    } finally {
      this.gathering.set(false);
    }
    if (moved() || this.press.request()) return;
    if (needs.length) await this.runPress('execute', needs);
    else this.gatherFailed.set('لا يوجد ما يمكن تنفيذه الآن.');
  }

  private async everyReady(): Promise<readonly NeedDto[]> {
    const filter = { familyId: this.familyId(), search: this.search(), turn: 'Now' as const };
    const ready = new Map<string, NeedDto>();
    await pageThrough(
      async (page, pageSize) => {
        const answer = await firstValueFrom(this.api.board(filter, page, pageSize));
        const rows = answer.body ?? [];
        for (const n of rows) if (canExecute(n, this.has)) ready.set(n.id, n);
        return { items: rows, totalCount: totalCount(answer.headers, rows.length) };
      },
      { firstPage: 0, onPage: () => ready.size < MAX_PRESS },
    );
    return [...ready.values()].slice(0, MAX_PRESS);
  }

  protected async runPress(mode: 'execute' | 'buy', needs: readonly NeedDto[]): Promise<void> {
    if (!needs.length) return;
    try {
      const r = await this.press.run(mode, needs);
      if (!r) return;
      this.refusals.set(r.refused);
      // A need closes a moment after its document (the outbox), so the list is read once more.
      clearTimeout(this.late);
      this.late = setTimeout(() => this.reload(), 2000);
    } catch (e: unknown) {
      this.refusals.set(Object.fromEntries(needs.map((n) => [n.id, this.messageOf(e)])));
    }
    this.reload();
  }

  private messageOf(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.';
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
