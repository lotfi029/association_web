/**
 * RD2-R1 (M5): a sponsorship's `thisMonthStatus` (None / Due / Partial / Paid / Late - one rule on the API) in Arabic,
 * and its pill tone. One place for Finance's sponsorships list and the sponsor's page.
 */
export function monthStatusLabel(s: string | null | undefined): string {
  return s === 'Paid' ? 'مدفوع' : s === 'Late' ? 'متأخر' : s === 'Partial' ? 'مدفوع جزئيًا' : s === 'Due' ? 'مستحق' : '—';
}

export function monthStatusVariant(s: string | null | undefined): 'success' | 'danger' | 'warning' | 'info' | 'archived' {
  return s === 'Paid' ? 'success' : s === 'Late' ? 'danger' : s === 'Partial' ? 'warning' : s === 'Due' ? 'info' : 'archived';
}
