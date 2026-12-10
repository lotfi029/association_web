import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { longDateCairo } from '@core/date/date';
import { number } from '@core/format/format';
import { QUICK_ACTIONS } from '@core/nav/quick-actions';
import { IA_GROUPS, IaPage, pageAllowed, pageLink, tabAllowed } from '@core/nav/ia';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { ActivityItem, DiscoveryApiService } from '@data/reference/discovery-api.service';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import { AmsAttentionList, AttentionItem } from '@ui/attention-list/attention-list';
import { AmsIcon, IconName } from '@ui/icon/icon';

import { HomeActivity } from './activity/home-activity';

type ModuleId = 'hr' | 'inv' | 'kit' | 'fin';
interface HomeTask extends AttentionItem {
  readonly module: ModuleId;
}

/** The labels of the counted attention rows (one per nav badge key), per the tab each count belongs to. */
const COUNT_ROWS: Readonly<
  Record<string, { title: string; tag: string; tone: AttentionItem['tagTone']; query?: Readonly<Record<string, string>> }>
> = {
  // INV2-S8: the stock entries and counts (`query` narrows the list the row opens).
  dDoc: { title: 'مستندات مخزون مسودة', tag: 'مسودة', tone: 'neutral', query: { status: 'Draft' } },
  trDoc: { title: 'تحويلات في الطريق', tag: 'في الطريق', tone: 'warning', query: { status: 'InTransit' } },
  dSa: { title: 'تسويات مسودة', tag: 'مسودة', tone: 'neutral', query: { status: 'Draft' } },
  openPo: { title: 'أوامر شراء مفتوحة', tag: 'شراء', tone: 'accent' },
  pendTrf: { title: 'مواد وصلت من المخزن بانتظار الاستلام', tag: 'استلام', tone: 'info' },
  readyLn: { title: 'بنود إنتاج جاهزة للتشغيل', tag: 'إنتاج', tone: 'accent' },
  expMeals: { title: 'دفعات وجبات انتهت صلاحيتها', tag: 'منتهية', tone: 'danger' },
  draftKmd: { title: 'أذون صرف وجبات بانتظار الصرف', tag: 'صرف', tone: 'neutral' },
  fRev: { title: 'حركات تلقائية تحتاج مراجعة', tag: 'مراجعة', tone: 'warning' },
  // R2W5: the late borrowers of the dashboard's month KPI (N7). NOAPP: no approval queue rows.
  lnLate: { title: 'مستفيدون متأخرون في القرض الحسن', tag: 'متأخر', tone: 'danger' },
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



/**
 * D2 (design v2, artboard Main; N2, D-9, D-10): «الرئيسية», where every role lands.
 * - The hero greets by the token's own name with today's Cairo date and the number of open tasks.
 * - «بحاجة إلى إجراء»: one row per non-zero nav count linking to its tab — each only when the user may see it;
 *   module chips filter the list. NOAPP: there is no approval queue (every document is finished in one step).
 * - «إجراءات سريعة» and «اليوم في الجمعية» are gated per item; a role with none of them keeps the greeting and its pages.
 * - «آخر النشاط» (D8) reads `GET /api/activity` (DA-3): each source only with its permission and scope, server-side.
 */
@Component({
  selector: 'app-home-page',
  imports: [RouterLink, AmsIcon, AmsAttentionList, HomeActivity],
  templateUrl: './home-page.html',
  styleUrl: './home-page.scss',
  host: { class: 'home' },
})
export class HomePage {
  private readonly permissions = inject(PermissionService);
  private readonly badges = inject(NavBadgeService);
  private readonly mealsOutApi = inject(KitchenMealsOutApiService);
  private readonly discovery = inject(DiscoveryApiService);

  protected readonly today = longDateCairo(true);
  protected readonly name = computed(() => this.permissions.displayName() || 'بك');
  private readonly has = (p: string) => this.permissions.has(p);

  protected readonly readyPortions = signal<number | null>(null);
  protected readonly busy = signal<string | null>(null);
  protected readonly filter = signal<ModuleId | 'all'>('all');

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    const jobs: Promise<unknown>[] = [];
    if (this.has(KitchenPermissions.Stock.View)) {
      jobs.push(
        // KW0: every available batch (in date, servings left) across the caller's kitchens.
        firstValueFrom(this.mealsOutApi.batches({ status: 'Available' }))
          .then((rows) => this.readyPortions.set(rows.reduce((s, b) => s + b.remaining, 0)))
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

  /** One row per other non-zero nav count the user can see (the bell's list), linking to its tab. */
  private countTasks = computed<HomeTask[]>(() => {
    const listed = new Set<string>();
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

  protected readonly tasks = computed<HomeTask[]>(() => this.countTasks());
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
    // INV3-W1: `dDoc` counts every Draft document (adjustments included), so it alone is the drafts total.
    const keys = ['dDoc']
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
    // INV3-W1: Draft documents (every type the caller can view), then Draft adjustments on their own.
    const draftEntries = this.badges.count('dDoc');
    if (draftEntries !== null)
      rows.push({
        id: 'drafts',
        label: 'مستندات مخزون مسودة',
        value: number(draftEntries),
        path: '/inventory/documents',
        query: { status: 'Draft' },
      });
    const draftCounts = this.badges.count('dSa');
    if (draftCounts !== null)
      rows.push({
        id: 'draftCounts',
        label: 'تسويات مسودة',
        value: number(draftCounts),
        path: '/inventory/documents',
        query: { tab: 'sa', status: 'Draft' },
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
    return rows;
  });

  protected readonly heroTiles = computed(() => {
    const tiles: { label: string; value: string }[] = [];
    const review = this.badges.count('fRev');
    if (review !== null) tiles.push({ label: 'حركات تحتاج مراجعة', value: number(review) });
    const portions = this.readyPortions();
    if (portions !== null) tiles.push({ label: 'حصص جاهزة', value: number(portions) });
    const drafts = this.inventoryDrafts();
    if (drafts !== null) tiles.push({ label: 'مسودات المخزون', value: number(drafts) });
    return tiles.slice(0, 3);
  });
}
