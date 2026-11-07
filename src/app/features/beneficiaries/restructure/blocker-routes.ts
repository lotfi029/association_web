/**
 * FAM-W3a (E4): where each restructure blocker is resolved — the page and its tab. `blocker-list` links a blocker there
 * only when the caller may open it (V3); `blocker-routes.spec.ts` proves every entry is a real IA page and tab.
 */
export const BLOCKER_PAGE: Readonly<Record<string, { readonly path: string; readonly tab: string }>> = {
  openLoan: { path: '/finance/loans', tab: 'loans' },
  pendingPayee: { path: '/finance/transactions', tab: 'register' },
  // INV2-S8: a draft family issue / return is a Draft stock entry now.
  draftDistribution: { path: '/inventory/stock-entries', tab: 'entries' },
  draftReturn: { path: '/inventory/stock-entries', tab: 'entries' },
  draftMealLine: { path: '/kitchen/meals', tab: 'distributions' },
};

export function blockerPage(code: string): { readonly path: string; readonly tab: string } | null {
  return BLOCKER_PAGE[code] ?? null;
}
