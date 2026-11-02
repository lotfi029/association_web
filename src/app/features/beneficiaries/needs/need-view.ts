import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import type { NeedCategoryNode, NeedLineStatus } from '@data/beneficiaries/models/need.model';
import type { PillVariant } from '@ui/pill/pill';

/** A line's / need's derived status → the pill. */
export function needStatusVariant(status: NeedLineStatus): PillVariant {
  switch (status) {
    case 'Open':
      return 'info';
    case 'Waiting':
      return 'warning';
    case 'InProgress':
      return 'accent';
    case 'Fulfilled':
      return 'success';
    default:
      return 'archived';
  }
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

/** Plan §5 / API `CheckTargetAsync`: why a person can't take a line under this root (minimum age, social status), or null.
 * An unknown age is refused when the root has a minimum age (the API does the same: `AgeYears ?? -1 < min`). */
export function ineligibleReason(root: NeedCategoryNode, p: Pick<FamilyMemberDto, 'ageYears' | 'socialStatus'>): string | null {
  // FC-FIX-1: the API refuses an unknown age when the root has a minimum (AgeYears ?? -1 < min), so the picker does too.
  if (root.minAge !== null && p.ageYears === null) return 'تاريخ الميلاد غير مسجل';
  if (root.minAge !== null && p.ageYears !== null && p.ageYears < root.minAge) return `أقل من ${root.minAge} سنة`;
  if (root.socialStatusIds.length > 0 && !(p.socialStatus && root.socialStatusIds.includes(p.socialStatus.id))) {
    return p.socialStatus ? `الحالة الاجتماعية «${p.socialStatus.nameAr}» غير مستحقة` : 'الحالة الاجتماعية غير مسجلة';
  }
  return null;
}
