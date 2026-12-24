import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';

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

/** BRD (the owner's design): the family file's five tabs, «الآن» first. The id is the URL segment (`/beneficiaries/<id>/<tab>`). */
export const PROFILE_TABS = [
  { id: 'now', label: 'الآن' },
  { id: 'members', label: 'الأفراد' },
  { id: 'living', label: 'المعيشة' },
  { id: 'aid', label: 'المساعدات' },
  { id: 'records', label: 'المستندات والسجل' },
] as const;

export type ProfileTabId = (typeof PROFILE_TABS)[number]['id'];

/**
 * The eleven old tabs, each now a section of one of the five. Its id is still an address (`/beneficiaries/<id>/money`),
 * so every stored link and every link inside the app opens the tab that holds it, at that section; `old` is the id an
 * older `?section=` link names.
 */
export const PROFILE_SECTIONS = [
  { id: 'general', tab: 'now', label: 'كل البيانات', old: 'info' },
  { id: 'members', tab: 'members', label: 'الأفراد', old: 'members' },
  { id: 'money', tab: 'living', label: 'الدخل والمصروفات', old: 'money' },
  { id: 'housing', tab: 'living', label: 'السكن', old: 'housing' },
  { id: 'research', tab: 'living', label: 'رأي الباحث', old: 'research' },
  { id: 'needs', tab: 'aid', label: 'الاحتياجات', old: 'needs' },
  { id: 'sponsorships', tab: 'aid', label: 'الكفالات', old: 'fin' },
  { id: 'distributions', tab: 'aid', label: 'التوزيعات والوجبات', old: 'dst' },
  { id: 'lendings', tab: 'aid', label: 'العهد المعارة', old: 'lnd' },
  { id: 'attachments', tab: 'records', label: 'المستندات', old: 'att' },
  { id: 'history', tab: 'records', label: 'السجل', old: 'hist' },
] as const satisfies readonly { readonly id: string; readonly tab: ProfileTabId; readonly label: string; readonly old: string }[];

export type ProfileSectionId = (typeof PROFILE_SECTIONS)[number]['id'];

/** «المساعدات»: the kinds after «الكل», the needs first. */
export const AID_KINDS: readonly ProfileSectionId[] = ['needs', 'sponsorships', 'distributions', 'lendings'];

export function sectionLabel(id: ProfileSectionId): string {
  return PROFILE_SECTIONS.find((s) => s.id === id)?.label ?? '';
}

export interface ProfilePlace {
  readonly tab: ProfileTabId;
  /** The section the address names, when it names one. */
  readonly section: ProfileSectionId | null;
}

/** A URL segment or an old `section` → the tab, and the section inside it (unknown → null). */
export function profilePlaceOf(value: string | null | undefined): ProfilePlace | null {
  if (!value) return null;
  const section = PROFILE_SECTIONS.find((s) => s.id === value || s.old === value);
  if (section) return { tab: section.tab, section: section.id };
  const tab = PROFILE_TABS.find((t) => t.id === value);
  return tab ? { tab: tab.id, section: null } : null;
}
