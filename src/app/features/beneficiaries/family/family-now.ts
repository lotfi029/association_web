import type { NeedDto } from '@data/beneficiaries/models/need.model';
import type { NeedRowAction } from '../needs/need-actions';
import { byNeedOrder } from '../needs/need-rules';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import { daysAgo } from '@util/date';

/** One thing a family waits for: what, and where it stands. `mine` = the signed-in user can move it on. */
export interface FamilyWait {
  readonly text: string;
  readonly detail: string | null;
  readonly mine: boolean;
  /** The open need, when that is what it waits for. */
  readonly needId: string | null;
}

/**
 * BRD «ما تنتظره الآن»: everything a family waits for, the first being the one its row shows. A stopped family says only
 * that; else what the user can move on (a need, then an unfinished research), then its place on the waiting list, then
 * what others are working on.
 */
export function familyWaits(f: BeneficiarySummary): readonly FamilyWait[] {
  const wait = (text: string, detail: string | null = null, mine = false, needId: string | null = null): FamilyWait => ({ text, detail, mine, needId });
  if (f.mergedInto) return [wait('ضُمّت إلى أسرة أخرى')];
  if (f.status === 'Suspended') return [wait('موقوفة', f.statusReason)];
  if (f.status === 'Inactive') return [wait('غير نشطة', f.statusReason)];

  const n = f.nextNeed;
  const need = n ? wait(n.titleAr, needPlace(n.kind, n.turn, n.waitsFor), n.turn !== 'Other', n.id) : null;
  return [
    ...(need?.mine ? [need] : []),
    ...(f.researcherOpinion === 'NeedsCompletion' ? [wait('البحث الاجتماعي غير مكتمل', null, true)] : []),
    ...(f.status === 'Waiting' ? [wait('دورها في قائمة الانتظار', f.statusSince ? daysAgo(f.statusSince) : null)] : []),
    ...(need && !need.mine ? [need] : []),
    ...(f.status !== 'Waiting' && f.waitingBeneficiariesCount > 0 ? [wait('فرد منها في قائمة الانتظار')] : []),
  ];
}

function needPlace(kind: string, turn: string, waitsFor: string | null): string {
  if (turn === 'Now') return kind === 'Finance' ? 'جاهز للصرف' : 'جاهز للتسليم';
  if (turn === 'Step') return 'ينقصه شيء منك';
  return waitsFor === 'Finance' ? 'عند المالية' : waitsFor === 'Stock' ? 'عند المخزن' : 'ينتظر إكمال البيانات';
}

/** Where the family lives, the nearest name first («إبشواي، الفيوم»). */
export function familyPlace(f: BeneficiarySummary): string {
  const a = f.standardAddress;
  return [a?.villageAr, a?.centerAr].filter(Boolean).join('، ') || a?.governorateAr || f.address || '—';
}

/** The needs the family still waits for, the urgent first (`byNeedOrder`). */
export function waitingNeeds(needs: readonly NeedDto[]): readonly NeedDto[] {
  return needs.filter((n) => n.status === 'Draft').sort(byNeedOrder);
}

/** «آخر ما وصلها»: the needs that reached the family, the latest first. */
export function lastReceived(needs: readonly NeedDto[], take = 5): readonly NeedDto[] {
  return needs
    .filter((n) => n.status === 'Completed')
    .sort((a, b) => b.statusDate.localeCompare(a.statusDate))
    .slice(0, take);
}

/** What a need is called in a list: the item, or the purpose of a sum. */
export function needTitle(n: Pick<NeedDto, 'kind' | 'categoryAr' | 'itemNameAr'>): string {
  return n.kind === 'Finance' ? n.categoryAr : (n.itemNameAr ?? n.categoryAr);
}

/** The word on a waiting need's one button, as the design says it: «تسليم», «صرف», «شراء». */
export function waitActionLabel(action: NeedRowAction, kind: string): string | null {
  if (action === 'execute') return kind === 'Finance' ? 'صرف' : kind === 'Lending' ? 'إعارة' : 'تسليم';
  if (action === 'buy') return 'شراء';
  return action === 'complete' ? 'إكمال البيانات' : null;
}
