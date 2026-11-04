/**
 * RD2-R1 (M5): a sponsorship's `thisMonthStatus` (None / Due / Partial / Paid / Late - one rule on the API) in Arabic,
 * and its pill tone. One place for Finance's sponsorships list and the sponsor's page.
 *
 * SPM (UI spec §1): the monthly model's sponsor status (None / Paid / Partial / Late / Unpaid - `SponsorMonthStatus`),
 * «لا مطلوب» · «مدفوع» · «جزئي» · «لم يدفع · متأخر» · «لم يدفع بعد». The old values keep their old words.
 */
export function monthStatusLabel(s: string | null | undefined): string {
  return s === 'Paid'
    ? 'مدفوع'
    : s === 'Late'
      ? 'متأخر'
      : s === 'Partial'
        ? 'مدفوع جزئيًا'
        : s === 'Due'
          ? 'مستحق'
          : s === 'Unpaid'
            ? 'لم يدفع بعد'
            : '—';
}

export function monthStatusVariant(s: string | null | undefined): 'success' | 'danger' | 'warning' | 'info' | 'archived' {
  return s === 'Paid' ? 'success' : s === 'Late' ? 'danger' : s === 'Partial' ? 'warning' : s === 'Due' ? 'info' : 'archived';
}

/** SPM sponsor status (sponsor × month) → its Arabic word (UI spec §1). An unknown value reads «—». */
export function sponsorStatusLabel(s: string | null | undefined): string {
  switch (s) {
    case 'None':
      return 'لا مطلوب';
    case 'Paid':
      return 'مدفوع';
    case 'Partial':
      return 'جزئي';
    case 'Late':
      return 'لم يدفع · متأخر';
    case 'Unpaid':
      return 'لم يدفع بعد';
    default:
      return '—';
  }
}

/** SPM sponsor status → its pill tone: مدفوع green, جزئي amber, متأخر red, the rest neutral. */
export function sponsorStatusVariant(s: string | null | undefined): 'success' | 'warning' | 'danger' | 'neutral' {
  return s === 'Paid' ? 'success' : s === 'Partial' ? 'warning' : s === 'Late' ? 'danger' : 'neutral';
}

/** SPM (UI spec §1): a sponsorship need line's status on the monthly screens. */
export function needLineStatusLabel(s: string | null | undefined): string {
  switch (s) {
    case 'Open':
      return 'مفتوح';
    case 'Waiting':
      return 'انتظار';
    case 'InProgress':
      return 'مكفول';
    case 'Fulfilled':
      return 'تم';
    case 'Cancelled':
      return 'ملغى';
    default:
      return '—';
  }
}

export function needLineStatusVariant(s: string | null | undefined): 'warning' | 'success' | 'info' | 'neutral' {
  return s === 'Waiting' ? 'warning' : s === 'InProgress' || s === 'Fulfilled' ? 'success' : s === 'Open' ? 'info' : 'neutral';
}

/** «عاجل» (danger) / «عادي» (neutral). */
export function priorityLabel(p: string | null | undefined): string {
  return p === 'Urgent' ? 'عاجل' : 'عادي';
}

export function priorityTone(p: string | null | undefined): 'danger' | 'neutral' {
  return p === 'Urgent' ? 'danger' : 'neutral';
}
