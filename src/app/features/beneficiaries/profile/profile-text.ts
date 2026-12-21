import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import { TERMS } from '@core/terms/terms';

/** FC W2: «المحافظة › المركز › القرية — التفاصيل» (the free text alone for a household saved before the address chain). */
export function addressText(d: BeneficiarySummary): string {
  const a = d.standardAddress;
  const chain = [a?.governorateAr, a?.centerAr, a?.villageAr].filter((x): x is string => !!x).join(' › ');
  const detail = a?.detail ?? d.address;
  return [chain, detail].filter((x) => !!x).join(' — ') || '—';
}

export function yesNoText(v: boolean | null): string {
  return v === null ? '—' : v ? 'نعم' : 'لا';
}

/** RD2 (R5.2): the household page's tabs - the URL segment (`/beneficiaries/<id>/<tab>`) and the old drawer's tab id,
 * which an older `?section=` link still names. */
export const PROFILE_TABS = [
  { id: 'general', label: 'البيانات العامة', old: 'info' },
  { id: 'members', label: TERMS.members, old: 'members' },
  { id: 'money', label: 'الدخل والمصروفات', old: 'money' },
  { id: 'needs', label: 'الاحتياجات', old: 'needs' },
  { id: 'housing', label: 'السكن', old: 'housing' },
  { id: 'research', label: 'رأي الباحث', old: 'research' },
  { id: 'sponsorships', label: 'الكفالات', old: 'fin' },
  { id: 'distributions', label: 'التوزيعات والوجبات', old: 'dst' },
  { id: 'lendings', label: 'العهد المعارة', old: 'lnd' },
  { id: 'attachments', label: 'المرفقات', old: 'att' },
  { id: 'history', label: 'السجل', old: 'hist' },
] as const;

export type ProfileTabId = (typeof PROFILE_TABS)[number]['id'];

/** NWF (D21): the profile tabs as three labelled, wrapping segmented bars instead of one scrolling row. */
export const PROFILE_TAB_GROUPS: readonly { readonly label: string; readonly ids: readonly ProfileTabId[] }[] = [
  { label: 'ملف الأسرة', ids: ['general', 'members', 'money', 'housing', 'research'] },
  { label: 'ما تتلقاه الأسرة', ids: ['needs', 'sponsorships', 'distributions', 'lendings'] },
  { label: 'المستندات', ids: ['attachments', 'history'] },
];

/** A URL tab or an old `section` → a tab id (unknown → null). */
export function profileTabOf(value: string | null | undefined): ProfileTabId | null {
  if (!value) return null;
  return PROFILE_TABS.find((t) => t.id === value || t.old === value)?.id ?? null;
}
