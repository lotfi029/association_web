import type { IconName } from '@ui/icon/icon';
import { NOTIFICATION_MODULES } from '../notification-modules';
import { KINDS_BY_MODULE } from './notification-words';

export interface KindGroup<T> {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly rows: readonly T[];
}

/** The kinds this version has words for, by number, under their module. One that the API knows and this version does not is left out. */
export function kindGroups<T extends { readonly kind: number }>(rows: readonly T[]): readonly KindGroup<T>[] {
  return Object.entries(KINDS_BY_MODULE)
    .map(([id, words]) => ({ id, ...NOTIFICATION_MODULES[id], rows: rows.filter((r) => r.kind in words).sort((a, b) => a.kind - b.kind) }))
    .filter((g) => g.rows.length > 0);
}
