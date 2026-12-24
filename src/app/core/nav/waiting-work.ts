import { IA_GROUPS, IaGroup, IaPage, IaTab, pageAllowed, tabAllowed } from './ia';

/** A count and the one page that owns it. */
export interface WaitingPlace {
  /** The count's key (`IaTab.badgeKeys`, `NavBadgeSource.key`). */
  readonly key: string;
  /** What waits, in words. */
  readonly label: string;
  readonly group: IaGroup;
  readonly page: IaPage;
  readonly tab: IaTab;
}

/** One kind of work that waits for the signed-in person, on the one page that owns it. */
export interface WaitingWork extends WaitingPlace {
  readonly count: number;
}

/** What each count counts, as the bell says it (a tab's own name, «الكل», says nothing there). */
const LABELS: Readonly<Record<string, string>> = {
  dDoc: 'مستندات مخزون مسودة',
  trDoc: 'تحويلات في الطريق',
  dSa: 'تسويات مسودة',
  openPo: 'أوامر شراء مفتوحة',
  needsNow: 'احتياجات يمكن صرفها',
  readyLn: 'بنود إنتاج جاهزة للتشغيل',
  pendTrf: 'مواد وصلت من المخزن بانتظار الاستلام',
  expMeals: 'دفعات وجبات انتهت صلاحيتها',
  draftKmd: 'أذون صرف وجبات بانتظار الصرف',
  fRev: 'حركات تلقائية تحتاج مراجعة',
  lnLate: 'مستفيدون متأخرون في القرض الحسن',
};

/** A count that includes others: draft documents are of every type, the adjustments among them. */
const CONTAINS: Readonly<Record<string, readonly string[]>> = { dDoc: ['dSa'] };

export function waitingLabel(key: string): string | null {
  return LABELS[key] ?? null;
}

/** Every count that can wait for one person, in menu order. A key belongs to one page: the first in the menu with a tab of
 * that key the person may open. A page that is not in their menu has none, so the bell never says more than the menu. */
export function waitingPlaces(has: (permission: string) => boolean): readonly WaitingPlace[] {
  const places = new Map<string, WaitingPlace>();
  for (const group of IA_GROUPS) {
    for (const page of group.pages) {
      if (!pageAllowed(page, has)) continue;
      for (const tab of page.tabs) {
        if (!tabAllowed(tab, has)) continue;
        for (const key of tab.badgeKeys ?? []) {
          if (!places.has(key)) places.set(key, { key, label: waitingLabel(key) ?? tab.label, group, page, tab });
        }
      }
    }
  }
  return [...places.values()];
}

/**
 * The work that waits for one person, in menu order, each piece once. The menu, the bell and the page tabs all show these
 * rows and nothing else adds counts up, so they agree (association_docs#72):
 * - a key belongs to one page (`waitingPlaces`);
 * - a count that contains another row is reduced by it;
 * - a zero, or a count that is not in (`null`), has no row.
 */
export function waitingWork(has: (permission: string) => boolean, count: (key: string) => number | null): readonly WaitingWork[] {
  const rows = waitingPlaces(has).map((place) => ({ ...place, count: count(place.key) ?? 0 }));
  const countOf = (key: string) => rows.find((row) => row.key === key)?.count ?? 0;
  return rows
    .map((row) => ({ ...row, count: row.count - (CONTAINS[row.key] ?? []).reduce((sum, key) => sum + countOf(key), 0) }))
    .filter((row) => row.count > 0);
}

/** What is not known yet of the waiting work: whether a count is still loading, and the places whose read failed. */
export interface WaitingUnknown {
  readonly loading: boolean;
  readonly failed: readonly WaitingPlace[];
}

/** The counts the person may read that are not in. While there is one, nobody may say that nothing waits: the bell and
 * «الرئيسية» both ask here. */
export function waitingUnknown(
  has: (permission: string) => boolean,
  counts: { pending(key: string): boolean; failed(key: string): boolean },
): WaitingUnknown {
  const out = waitingPlaces(has).filter((place) => counts.pending(place.key));
  const failed = out.filter((place) => counts.failed(place.key));
  return { loading: failed.length < out.length, failed };
}

/** The one way these counts are added up. */
export function waitingTotal(rows: readonly WaitingWork[]): number {
  return rows.reduce((sum, row) => sum + row.count, 0);
}

/** Where a row's work is: its page, on its tab when the page has several. */
export function waitingLink({ page, tab }: WaitingWork): { readonly path: string; readonly query: Record<string, string> | null } {
  return { path: page.path, query: page.tabs.length > 1 || page.requiresTab ? { [page.tabParam]: tab.id } : null };
}
