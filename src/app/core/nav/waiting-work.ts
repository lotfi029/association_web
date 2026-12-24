import { IA_GROUPS, IaGroup, IaPage, IaTab, tabAllowed } from './ia';

/** One kind of work that waits for the signed-in person, on the one page that owns it. */
export interface WaitingWork {
  /** The count's key (`IaTab.badgeKeys`, `NavBadgeSource.key`). */
  readonly key: string;
  readonly count: number;
  /** What waits, in words. */
  readonly label: string;
  readonly group: IaGroup;
  readonly page: IaPage;
  readonly tab: IaTab;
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

/**
 * The work that waits for one person, in menu order, each piece once. The menu, the bell and the page tabs all show these
 * rows and nothing else adds counts up, so they agree (association_docs#72):
 * - a key belongs to one page: the first in the menu with a tab of that key the person may open;
 * - a count that contains another row is reduced by it;
 * - a zero, or a count that is not in (`null`), has no row.
 */
export function waitingWork(has: (permission: string) => boolean, count: (key: string) => number | null): readonly WaitingWork[] {
  const rows = new Map<string, WaitingWork>();
  for (const group of IA_GROUPS) {
    for (const page of group.pages) {
      for (const tab of page.tabs) {
        if (!tabAllowed(tab, has)) continue;
        for (const key of tab.badgeKeys ?? []) {
          if (!rows.has(key)) rows.set(key, { key, count: count(key) ?? 0, label: waitingLabel(key) ?? tab.label, group, page, tab });
        }
      }
    }
  }
  return [...rows.values()]
    .map((row) => ({ ...row, count: row.count - (CONTAINS[row.key] ?? []).reduce((sum, key) => sum + (rows.get(key)?.count ?? 0), 0) }))
    .filter((row) => row.count > 0);
}

/** The one way these counts are added up. */
export function waitingTotal(rows: readonly WaitingWork[]): number {
  return rows.reduce((sum, row) => sum + row.count, 0);
}

/** Where a row's work is: its page, on its tab when the page has several. */
export function waitingLink({ page, tab }: WaitingWork): { readonly path: string; readonly query: Record<string, string> | null } {
  return { path: page.path, query: page.tabs.length > 1 || page.requiresTab ? { [page.tabParam]: tab.id } : null };
}
