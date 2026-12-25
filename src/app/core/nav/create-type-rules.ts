import { arabicIncludes } from '@util/arabic-normalize';
import { CREATE_GROUPS, CREATE_TYPES, type CreateGroup, type CreateType, USUAL_CREATE_IDS } from './create-types';
import { canOpen } from './ia';

/** Who may create it and where its window opens. */
export type CreateAddress = Pick<CreateType, 'permission' | 'also' | 'path' | 'query'>;

/** A person may create something when they hold what its create button checks, and may open the tab its window lives on
 * (otherwise the click would land on a refusal or on another tab). */
export function mayCreate(t: CreateAddress, has: (permission: string) => boolean): boolean {
  return [t.permission].flat().some(has) && (t.also ?? []).every(has) && canOpen(t.path, has, t.query['tab']);
}

/** The types a person may create. */
export function allowedCreateTypes(has: (permission: string) => boolean): readonly CreateType[] {
  return CREATE_TYPES.filter((t) => mayCreate(t, has));
}

/** A person's large buttons: the first six of the owner's list among `allowed`; fewer when fewer are allowed. */
export function usualCreateTypes(allowed: readonly CreateType[]): readonly CreateType[] {
  return USUAL_CREATE_IDS.flatMap((id) => allowed.filter((t) => t.id === id)).slice(0, 6);
}

/** The types whose names, description or group hold every word of `query` (Arabic-folded); all of them for no text. */
export function searchCreateTypes(types: readonly CreateType[], query: string): readonly CreateType[] {
  return types.filter((t) => arabicIncludes(`${t.short} ${t.label} ${t.detail} ${CREATE_GROUPS.find((g) => g.id === t.group)?.label ?? ''}`, query));
}

/** `types` under their groups; a group with none is left out. */
export function groupedCreateTypes(types: readonly CreateType[]): readonly (CreateGroup & { readonly types: readonly CreateType[] })[] {
  return CREATE_GROUPS.map((g) => ({ ...g, types: types.filter((t) => t.group === g.id) })).filter((g) => g.types.length > 0);
}
