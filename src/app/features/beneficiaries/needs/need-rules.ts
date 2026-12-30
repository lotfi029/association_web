import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import type { NeedCategoryNode, NeedDto, NeedStatus, NeedTag } from '@data/beneficiaries/models/need.model';
import type { PillVariant } from '@ui/pill/pill';

/** NWF (05): a need's status → the pill (the same tones as `STATUS_MAP`). */
export function needStatusVariant(status: NeedStatus): PillVariant {
  switch (status) {
    case 'Draft':
      return 'warning';
    case 'Completed':
      return 'success';
    case 'Returned':
      return 'info';
    case 'Reversed':
      return 'neutral';
    default:
      return 'archived';
  }
}

/** The need's one state in a list, for the signed-in user: ready, what it lacks, or whom it waits for. */
export function needState(n: Pick<NeedDto, 'status' | 'statusAr' | 'kind' | 'tags' | 'missing' | 'turn' | 'waitsFor'>): { readonly label: string; readonly tone: PillVariant } {
  return n.status === 'Draft' ? waitingNeedState(n) : { label: n.statusAr, tone: needStatusVariant(n.status) };
}

/** An open need, as much of it as its reader has: a family's `nextNeed` from an older API has no `tags` and `missing`. */
interface WaitingNeed {
  readonly kind: string;
  readonly turn: string;
  readonly waitsFor: string | null;
  readonly tags?: readonly NeedTag[] | null;
  readonly missing?: readonly string[] | null;
}

/** The one place that words an open need: «الأسر» (through `familyWaits`), «الآن», the need's window and the needs page. */
export function waitingNeedState(n: WaitingNeed): { readonly label: string; readonly tone: PillVariant } {
  if (n.turn === 'Now') return { label: n.kind === 'Finance' ? 'جاهز للصرف' : 'متاح الآن', tone: 'success' };
  if (n.turn === 'Other') {
    const label = n.waitsFor === 'Finance' ? 'بانتظار المالية' : n.waitsFor === 'Stock' ? 'بانتظار المخزن' : 'بانتظار إكمال البيانات';
    return { label, tone: 'info' };
  }
  // The user's own step, and the reader was not told which.
  if (!n.tags || !n.missing) return { label: 'ينقصه شيء منك', tone: 'danger' };
  if (n.tags.includes('AwaitingCompletion')) return { label: 'المستند ينتظر الإكمال', tone: 'info' };
  const missing = n.missing.filter((m) => m !== 'المخزن' && m !== 'الحساب');
  if (missing.length) return { label: `ينقصه: ${missing.join('، ')}`, tone: 'danger' };
  if (n.tags.includes('Buying')) return { label: 'قيد الشراء', tone: 'info' };
  return { label: 'غير متاح', tone: 'danger' };
}

/** NWF (01-product "Tags"): a live tag → the pill under the status. */
export function needTagVariant(tag: NeedTag): PillVariant {
  switch (tag) {
    case 'Available':
      return 'success';
    case 'Unavailable':
    case 'Incomplete':
      return 'danger';
    case 'Buying':
    case 'AwaitingCompletion':
      return 'info';
    default:
      return 'neutral';
  }
}

/** 01-product «تعديل»: every field of a Draft, not while a Draft document made from it waits (D24). */
export function canEditAll(n: Pick<NeedDto, 'status' | 'tags'>): boolean {
  return n.status === 'Draft' && !n.tags.includes('AwaitingCompletion');
}

/** 01-product «إلغاء»: a Draft, not «بانتظار الإكمال». */
export function canCancel(n: Pick<NeedDto, 'status' | 'tags'>): boolean {
  return canEditAll(n);
}

/** Priority (عاجل first), then the creation time, then the id: the list's order (01-product). */
export function byNeedOrder(a: NeedDto, b: NeedDto): number {
  const p = (x: NeedDto) => (x.priority === 'Urgent' ? 0 : 1);
  return p(a) - p(b) || a.createdAtUtc.localeCompare(b.createdAtUtc) || a.id.localeCompare(b.id);
}

export interface FlatNode {
  readonly node: NeedCategoryNode;
  readonly path: string;
}

/** Every selectable, active node under a root (the root itself first when it is selectable), labelled by its path. */
export function selectableUnder(root: NeedCategoryNode): readonly FlatNode[] {
  const out: FlatNode[] = [];
  const walk = (n: NeedCategoryNode, path: string): void => {
    if (!n.isActive) return;
    if (n.isSelectable) out.push({ node: n, path });
    for (const c of [...n.children].sort((a, b) => a.sortOrder - b.sortOrder)) walk(c, `${path} › ${c.nameAr}`);
  };
  walk(root, root.nameAr);
  return out;
}

/** The API's root rules (`NeedRootRules`): why a person can't take a need under this root (minimum age, social status),
 * or null. An unknown age is refused when the root has a minimum age (the API does the same). */
export function ineligibleReason(root: NeedCategoryNode, p: Pick<FamilyMemberDto, 'ageYears' | 'socialStatus'>): string | null {
  if (root.minAge !== null && p.ageYears === null) return 'تاريخ الميلاد غير مسجل';
  if (root.minAge !== null && p.ageYears !== null && p.ageYears < root.minAge) return `أقل من ${root.minAge} سنة`;
  if (root.socialStatusIds.length > 0 && !(p.socialStatus && root.socialStatusIds.includes(p.socialStatus.id))) {
    return p.socialStatus ? `الحالة الاجتماعية «${p.socialStatus.nameAr}» غير مستحقة` : 'الحالة الاجتماعية غير مسجلة';
  }
  return null;
}

/** Why a root can't take a need for the family as a whole (`person` null) or for this person, or null when it can. */
export function rootRefusal(root: NeedCategoryNode, person: Pick<FamilyMemberDto, 'ageYears' | 'socialStatus'> | null): string | null {
  if (!root.isActive) return 'غير مفعّل';
  if (person === null) return root.target === 'Beneficiary' ? 'لفرد فقط' : null;
  if (root.target === 'Family') return 'للأسرة كلها فقط';
  return ineligibleReason(root, person);
}
