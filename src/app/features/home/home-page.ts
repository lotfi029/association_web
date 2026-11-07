import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, formatDateRange, longDateCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { QUICK_ACTIONS } from '@core/nav/quick-actions';
import { IA_GROUPS, IaPage, pageAllowed, pageLink, tabAllowed } from '@core/nav/ia';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, HrPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { LeaveQueueApiService, PendingLeave } from '@data/hr/leave-queue-api.service';
import { ActivityItem, DiscoveryApiService } from '@data/reference/discovery-api.service';
import { MealBatchesApiService } from '@data/kitchen/meal-batches-api.service';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import type { ProductionExtraSummary } from '@data/kitchen/models/production-extra.model';
import { ProductionExtrasApiService } from '@data/kitchen/production-extras-api.service';
import type { TransactionSummary } from '@data/finance/models/transaction.model';
import { AmsAttentionList, AttentionItem } from '@ui/attention-list/attention-list';
import { AmsIcon, IconName } from '@ui/icon/icon';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { enumLabel } from '@util/enum-labels';
import { pageThrough } from '@util/page-through';
import { ToastBus } from '@util/toast-bus';

import { HomeActivity } from './activity/home-activity';

type ModuleId = 'hr' | 'inv' | 'kit' | 'fin';
interface HomeTask extends AttentionItem {
  readonly module: ModuleId;
}

/** The labels of the counted attention rows (one per nav badge key), per the tab each count belongs to. */
const COUNT_ROWS: Readonly<
  Record<string, { title: string; tag: string; tone: AttentionItem['tagTone']; query?: Readonly<Record<string, string>> }>
> = {
  leave: { title: 'طلبات إجازة قيد المراجعة', tag: 'إجازات', tone: 'info' },
  // INV2-S8: the stock entries and counts (`query` narrows the list the row opens).
  dEnt: { title: 'حركات مخزون مسودة', tag: 'مسودة', tone: 'neutral', query: { status: 'Draft' } },
  trEnt: { title: 'تحويلات في الطريق', tag: 'في الطريق', tone: 'warning', query: { status: 'InTransit' } },
  dCnt: { title: 'جرد مسودة', tag: 'مسودة', tone: 'neutral', query: { status: 'Draft' } },
  openReq: { title: 'طلبات مطابخ مفتوحة', tag: 'طلب مطبخ', tone: 'info' },
  pendKrr: { title: 'مرتجعات مطبخ بانتظار الاستلام', tag: 'مرتجع', tone: 'warning' },
  openPo: { title: 'أوامر شراء مفتوحة', tag: 'شراء', tone: 'accent' },
  pendDel: { title: 'مواد وصلت من المخزن بانتظار الاستلام', tag: 'استلام', tone: 'info' },
  readyPo: { title: 'أوامر إنتاج جاهزة للتنفيذ', tag: 'إنتاج', tone: 'accent' },
  expMeals: { title: 'دفعات وجبات انتهت صلاحيتها', tag: 'منتهية', tone: 'danger' },
  draftKmd: { title: 'أذون صرف وجبات مسودة', tag: 'مسودة', tone: 'neutral' },
  fAppr: { title: 'حركات مالية بانتظار الاعتماد', tag: 'اعتماد مالي', tone: 'warning' },
  fRev: { title: 'حركات تلقائية تحتاج مراجعة', tag: 'مراجعة', tone: 'warning' },
  fOver: { title: 'أقساط كفالات متأخرة', tag: 'متأخر', tone: 'danger' },
  // R2W5: the loans workspace (G9-B) and the late borrowers of the dashboard's month KPI (N7).
  lnAppr: { title: 'تحتاج اعتمادك — القرض الحسن', tag: 'قرض', tone: 'warning' },
  lnLate: { title: 'مستفيدون متأخرون في القرض الحسن', tag: 'متأخر', tone: 'danger' },
  // KXW-3 (FR-017, W4): `xtrPend` = the badge's `pendingApproval` (it leaves out the caller's own requests).
  xtrPend: { title: 'مواد إضافية بانتظار الاعتماد', tag: 'مادة إضافية', tone: 'warning' },
  xtrAct: { title: 'مواد إضافية تحتاج إجراء', tag: 'مادة إضافية', tone: 'danger' },
};

const MODULE_OF_GROUP: Readonly<Record<string, ModuleId>> = {
  hr: 'hr',
  inv: 'inv',
  bensup: 'inv',
  kit: 'kit',
  fin: 'fin',
};
const MODULE_ICON: Readonly<Record<ModuleId, IconName>> = {
  hr: 'users',
  inv: 'package',
  kit: 'chef',
  fin: 'wallet',
};
const MODULE_LABEL: Readonly<Record<ModuleId, string>> = {
  hr: 'الموارد البشرية',
  inv: 'المخزون',
  kit: 'المطبخ',
  fin: 'الحسابات',
};
const LEAVE_KIND: Readonly<Record<string, string>> = {
  AnnualVacation: 'إجازة سنوية',
  UnpaidVacation: 'إجازة بدون أجر',
  HourlyPermission: 'إذن بالساعات',
};


/**
 * D2 (design v2, artboard Main; N2, D-9, D-10): «الرئيسية», where every role lands.
 * - The hero greets by the token's own name with today's Cairo date and the number of open tasks.
 * - «بحاجة إلى إجراء»: the pending leave requests (inline «اعتماد» / «رفض» for `HR.Leaves.Approve` / `.Reject`), the
 *   finance approval queue (inline «اعتماد» for `Finance.Transactions.Approve`, never on a document the user created —
 *   SelfApproval), then one row per other non-zero nav count linking to its tab — each only when the user may see it;
 *   module chips filter the list.
 * - «إجراءات سريعة» and «اليوم في الجمعية» are gated per item; a role with none of them keeps the greeting and its pages.
 * - «آخر النشاط» (D8) reads `GET /api/activity` (DA-3): each source only with its permission and scope, server-side.
 */
/** KXW-6 (P2): Home reads one page of pending extras. */
export const HOME_EXTRAS_PAGE = 20;

/** KXW-6 (R3): the «مواد إضافية بانتظار الاعتماد» count row is dropped only when the rows shown already cover the whole
 * queue — 0 approvable rows on the page (all the caller's own) keep it, so the queue is still reachable. */
export function extraPendingCountListed(shown: number, xtrPend: number | null): boolean {
  return shown > 0 && (xtrPend ?? 0) <= shown;
}

@Component({
  selector: 'app-home-page',
  imports: [RouterLink, AmsIcon, AmsAttentionList, AmsReasonDialog, HomeActivity],
  templateUrl: './home-page.html',
  styleUrl: './home-page.scss',
  host: { class: 'home' },
})
export class HomePage {
  private readonly permissions = inject(PermissionService);
  private readonly badges = inject(NavBadgeService);
  private readonly leavesApi = inject(LeaveQueueApiService);
  private readonly transactionsApi = inject(TransactionsApiService);
  private readonly mealBatchesApi = inject(MealBatchesApiService);
  private readonly extrasApi = inject(ProductionExtrasApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly discovery = inject(DiscoveryApiService);
  private readonly rejectDialog = viewChild.required<AmsReasonDialog>('rejectDialog');

  protected readonly today = longDateCairo(true);
  protected readonly name = computed(() => this.permissions.displayName() || 'بك');
  private readonly has = (p: string) => this.permissions.has(p);

  protected readonly leaves = signal<readonly PendingLeave[]>([]);
  private readonly leavesTotal = signal(0);
  protected readonly approvals = signal<readonly TransactionSummary[]>([]);
  protected readonly approvalsTotal = signal<number | null>(null);
  protected readonly readyPortions = signal<number | null>(null);
  /** KXW-3 (W4): the pending extras the caller may approve (`canApprove === true` — never their own). */
  protected readonly extras = signal<readonly ProductionExtraSummary[]>([]);
  protected readonly busy = signal<string | null>(null);
  protected readonly filter = signal<ModuleId | 'all'>('all');

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    const jobs: Promise<unknown>[] = [];
    if (this.has(HrPermissions.Leaves.View)) {
      jobs.push(
        firstValueFrom(this.leavesApi.pending(5))
          .then((p) => {
            this.leaves.set(p.items);
            this.leavesTotal.set(p.totalCount);
          })
          .catch(() => this.leaves.set([])),
      );
    }
    if (this.has(FinancePermissions.Transactions.Approve)) {
      jobs.push(
        // WEBF-7: the whole queue (1-based pages of 200), not its first page — the total and «the newest five» need
        // every row.
        pageThrough((page, size) => firstValueFrom(this.transactionsApi.approvals(page, size)), { firstPage: 1 })
          .then((p) => {
            this.approvals.set(p.items);
            this.approvalsTotal.set(p.items.reduce((s, t) => s + t.amount, 0));
          })
          .catch(() => this.approvals.set([])),
      );
    }
    if (this.has(KitchenPermissions.Extras.Approve)) {
      jobs.push(
        // KXW-6 (P2): one page (the newest 20), never the whole queue — the queue total is the `xtrPend` count row
        firstValueFrom(this.extrasApi.page({ status: 'PendingApproval' }, 0, HOME_EXTRAS_PAGE))
          .then((p) => this.extras.set(p.items.filter((r) => r.canApprove === true)))
          .catch(() => this.extras.set([])),
      );
    }
    if (this.has(KitchenPermissions.Stock.View)) {
      jobs.push(
        // WEBF-7: every available batch (0-based pages of 200).
        pageThrough((page, size) => firstValueFrom(this.mealBatchesApi.list(undefined, undefined, true, page, size)), { firstPage: 0 })
          .then((p) =>
            this.readyPortions.set(
              p.items.filter((b) => !b.isExpired).reduce((s, b) => s + b.remainingQty, 0),
            ),
          )
          .catch(() => this.readyPortions.set(null)),
      );
    }
    // D8 (DA-3): «آخر النشاط» — every source filtered by the caller's permissions and scope on the server.
    jobs.push(
      firstValueFrom(this.discovery.activity(8))
        .then((a) => this.activity.set(a))
        .catch(() => this.activity.set([])),
    );
    await Promise.all(jobs);
  }

  protected readonly activity = signal<readonly ActivityItem[] | null>(null);

  // ─── «بحاجة إلى إجراء» ─────────────────────────────────────────────────────────────────────────────────────────

  private leaveTasks = computed<HomeTask[]>(() => {
    const me = this.permissions.employeeId();
    return this.leaves().map((l) => {
      const actions: NonNullable<AttentionItem['actions']>[number][] = [];
      // D-10: inline only where the user may decide — never on their own request (the most conservative reading).
      const own = !!me && l.employeeId === me;
      if (!own && this.has(HrPermissions.Leaves.Reject))
        actions.push({ id: 'reject-leave', label: 'رفض', variant: 'danger' });
      if (!own && this.has(HrPermissions.Leaves.Approve))
        actions.push({ id: 'approve-leave', label: 'اعتماد', variant: 'primary' });
      const when =
        l.kind === 'HourlyPermission'
          ? `${formatDateOnly(l.startDate)} · ${(l.startTime ?? '').slice(0, 5)} – ${(l.endTime ?? '').slice(0, 5)} · ${number(l.hours)} ساعة`
          : `${formatDateRange(l.startDate, l.endDate)} · ${number(l.days)} يوم`;
      return {
        id: `leave:${l.id}`,
        module: 'hr' as const,
        icon: 'calendar' as const,
        title: l.employeeName,
        meta: [when, l.reason].filter(Boolean).join(' · '),
        tag: LEAVE_KIND[l.kind] ?? 'إجازة',
        tagTone: l.kind === 'HourlyPermission' ? ('info' as const) : ('accent' as const),
        link: '/leaves',
        linkLabel: 'فتح',
        actions,
      };
    });
  });

  private approvalTasks = computed<HomeTask[]>(() => {
    const me = this.permissions.employeeId();
    // The five newest (C-5: sorted, not taken on trust from the API's page order); the whole queue is one click away
    // (its count row).
    return [...this.approvals()]
      .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc) || b.number.localeCompare(a.number))
      .slice(0, 5)
      .map((t) => {
        const own = !!me && t.createdBy === me;
        const account =
          t.accountNameAr ?? [t.fromAccountNameAr, t.toAccountNameAr].filter(Boolean).join(' ← ');
        return {
          id: `tx:${t.id}`,
          module: 'fin' as const,
          icon: 'wallet' as const,
          title: `${enumLabel('transactionType', t.type)} ${money(t.amount)}${t.categoryNameAr ? ` — ${t.categoryNameAr}` : ''}`,
          meta: [t.fundNameAr, account, t.number].filter(Boolean).join(' · '),
          tag: 'اعتماد مالي',
          tagTone: 'warning' as const,
          link: '/finance/transactions',
          linkQuery: { tab: 'approvals', open: t.id },
          linkLabel: 'فتح',
          // D-10 + SelfApproval: never an inline approve on the user's own document.
          actions: own ? [] : [{ id: 'approve-tx', label: 'اعتماد', variant: 'primary' as const }],
        };
      });
  });

  /** KXW-3 (W4): the five newest approvable extras, an inline «اعتماد» each (the approval scope is org-wide — no kitchen
   * picker); the whole queue is the `xtrPend` count row. */
  private extraTasks = computed<HomeTask[]>(() =>
    [...this.extras()]
      .sort((a, b) => b.requestedAtUtc.localeCompare(a.requestedAtUtc) || b.number.localeCompare(a.number))
      .slice(0, 5)
      .map((x) => ({
        id: `xtr:${x.id}`,
        module: 'kit' as const,
        icon: 'flame' as const,
        title: `مادة إضافية: ${x.productNameAr} ${number(x.quantity)}${x.unitNameAr ? ` ${x.unitNameAr}` : ''}${x.estimatedValue !== null && x.estimatedValue !== undefined ? ` — ${money(x.estimatedValue)}` : ''}`,
        meta: [x.number, x.kitchenNameAr, x.mealNameAr, x.requestedByNameAr].filter(Boolean).join(' · '),
        tag: 'اعتماد مادة إضافية',
        tagTone: 'warning' as const,
        link: '/kitchen/production',
        linkQuery: { tab: 'extras', open: x.id },
        linkLabel: 'فتح',
        actions: [{ id: 'approve-extra', label: 'اعتماد', variant: 'primary' as const }],
      })),
  );

  /** One row per other non-zero nav count the user can see (the bell's list), linking to its tab. */
  private countTasks = computed<HomeTask[]>(() => {
    const listed = new Set<string>();
    // A queue longer than the rows shown keeps its count row too (the link to the whole queue).
    if (this.leaves().length && this.leavesTotal() <= this.leaves().length) listed.add('leave');
    if (this.approvals().length && this.approvals().length <= 5) listed.add('fAppr');
    if (extraPendingCountListed(this.extraTasks().length, this.badges.count('xtrPend'))) listed.add('xtrPend');
    const out: HomeTask[] = [];
    for (const g of IA_GROUPS) {
      if (!g.id) continue;
      for (const page of g.pages) {
        if (!pageAllowed(page, this.has)) continue;
        for (const t of page.tabs) {
          if (!tabAllowed(t, this.has)) continue;
          for (const key of t.badgeKeys ?? []) {
            if (listed.has(key)) continue;
            const count = this.badges.count(key) ?? 0;
            const row = COUNT_ROWS[key];
            if (!count || !row) continue;
            listed.add(key);
            const module = MODULE_OF_GROUP[g.id];
            out.push({
              id: `count:${key}`,
              module,
              icon: MODULE_ICON[module],
              title: `${number(count)} ${row.title}`,
              meta: `${page.title ?? page.label} · ${t.label}`,
              tag: row.tag,
              tagTone: row.tone,
              link: page.path,
              linkQuery:
                page.tabs.length > 1 || page.requiresTab || row.query
                  ? { ...(page.tabs.length > 1 || page.requiresTab ? { [page.tabParam]: t.id } : {}), ...(row.query ?? {}) }
                  : null,
              linkLabel: 'فتح',
            });
          }
        }
      }
    }
    return out;
  });

  protected readonly tasks = computed<HomeTask[]>(() => [
    ...this.leaveTasks(),
    ...this.approvalTasks(),
    ...this.extraTasks(),
    ...this.countTasks(),
  ]);
  protected readonly visibleTasks = computed(() =>
    this.filter() === 'all' ? this.tasks() : this.tasks().filter((t) => t.module === this.filter()),
  );
  protected readonly chips = computed(() => {
    const counts = new Map<ModuleId, number>();
    for (const t of this.tasks()) counts.set(t.module, (counts.get(t.module) ?? 0) + 1);
    return [
      { id: 'all' as const, label: 'الكل', count: this.tasks().length },
      ...(['hr', 'inv', 'kit', 'fin'] as const)
        .filter((m) => counts.has(m))
        .map((m) => ({ id: m, label: MODULE_LABEL[m], count: counts.get(m)! })),
    ];
  });

  protected async onAction(event: { item: AttentionItem; action: string }): Promise<void> {
    const [kind, id] = event.item.id.split(':');
    this.busy.set(event.item.id);
    try {
      if (event.action === 'approve-leave') {
        await firstValueFrom(this.leavesApi.approve(id));
        this.toast.show('تم اعتماد الطلب.', 'success');
        this.leaves.update((rows) => rows.filter((r) => r.id !== id));
        this.badges.invalidate('leave');
      } else if (event.action === 'reject-leave') {
        const reason = await this.rejectDialog().request();
        if (reason === null) return;
        await firstValueFrom(this.leavesApi.reject(id, reason));
        this.toast.show('تم رفض الطلب.', 'success');
        this.leaves.update((rows) => rows.filter((r) => r.id !== id));
        this.badges.invalidate('leave');
      } else if (kind === 'xtr' && event.action === 'approve-extra') {
        const r = await firstValueFrom(this.extrasApi.approve(id, null));
        this.toast.show(`اعتُمدت المادة الإضافية ${r.number}.`, 'success');
        this.extras.update((rows) => rows.filter((x) => x.id !== id));
        // the interceptor refreshes xtrPend/xtrAct on /api/kitchen/extras writes (KXW-0)
      } else if (kind === 'tx' && event.action === 'approve-tx') {
        await firstValueFrom(this.transactionsApi.approve(id));
        this.toast.show('تم الاعتماد.', 'success');
        this.approvals.update((rows) => rows.filter((r) => r.id !== id));
        this.approvalsTotal.set(this.approvals().reduce((s, t) => s + t.amount, 0));
        this.badges.invalidateMany(['fAppr', 'fRev']);
      }
    } catch (error) {
      if (error instanceof HttpErrorResponse) this.errors.toastFor(error);
    } finally {
      this.busy.set(null);
    }
  }

  // ─── «إجراءات سريعة» / «اليوم في الجمعية» / hero ───────────────────────────────────────────────────────────────

  protected readonly quick = computed(() => QUICK_ACTIONS.filter((q) => this.has(q.permission)).map((q) => ({ ...q, icon: q.icon as IconName })));

  /** A role with no create action keeps a way into its own pages (N2). */
  protected readonly pages = computed(() =>
    IA_GROUPS.flatMap((g) => g.pages)
      .filter((p: IaPage) => pageAllowed(p, this.has))
      .map((p) => ({
        id: p.id,
        label: p.title ?? p.label,
        icon: p.icon,
        link: pageLink(p, this.has),
      })),
  );

  private readonly inventoryDrafts = computed(() => {
    const keys = ['dEnt', 'dCnt']
      .map((k) => this.badges.count(k))
      .filter((n): n is number => n !== null);
    return keys.length ? keys.reduce((a, b) => a + b, 0) : null;
  });

  protected readonly today_ = computed(() => {
    const rows: {
      id: string;
      label: string;
      value: string;
      unit?: string;
      path: string;
      query: Record<string, string> | null;
    }[] = [];
    const leave = this.badges.count('leave');
    if (leave !== null)
      rows.push({
        id: 'leave',
        label: 'طلبات إجازة قيد المراجعة',
        value: number(leave),
        path: '/leaves',
        query: null,
      });
    // INV2-S8: entries and counts each with its own number and link (a Draft kitchen return is `pendKrr`, not here).
    const draftEntries = this.badges.count('dEnt');
    if (draftEntries !== null)
      rows.push({
        id: 'drafts',
        label: 'حركات مخزون مسودة',
        value: number(draftEntries),
        path: '/inventory/stock-entries',
        query: { status: 'Draft' },
      });
    const draftCounts = this.badges.count('dCnt');
    if (draftCounts !== null)
      rows.push({
        id: 'draftCounts',
        label: 'جرد مسودة',
        value: number(draftCounts),
        path: '/inventory/stock-counts',
        query: { status: 'Draft' },
      });
    const portions = this.readyPortions();
    if (portions !== null)
      rows.push({
        id: 'portions',
        label: 'حصص وجبات جاهزة للصرف',
        value: number(portions),
        path: '/kitchen/meals',
        query: { tab: 'batches' },
      });
    const total = this.approvalsTotal();
    if (total !== null)
      rows.push({
        id: 'fin',
        label: 'بانتظار الاعتماد المالي',
        value: money(total),
        path: '/finance/transactions',
        query: { tab: 'approvals' },
      });
    return rows;
  });

  protected readonly heroTiles = computed(() => {
    const tiles: { label: string; value: string }[] = [];
    const leave = this.badges.count('leave');
    if (leave !== null) tiles.push({ label: 'إجازات معلّقة', value: number(leave) });
    const appr = this.badges.count('fAppr');
    if (appr !== null) tiles.push({ label: 'اعتمادات مالية', value: number(appr) });
    const portions = this.readyPortions();
    if (portions !== null) tiles.push({ label: 'حصص جاهزة', value: number(portions) });
    const drafts = this.inventoryDrafts();
    if (drafts !== null) tiles.push({ label: 'مسودات المخزون', value: number(drafts) });
    return tiles.slice(0, 3);
  });
}
