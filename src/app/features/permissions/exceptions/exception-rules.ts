import { IdentityPermissions } from '@core/permissions/permissions';
import { countAr } from '@util/date';
import type { PermissionCatalogEntry, PermissionMap, PermissionSource } from '../models/permission.model';

/** One permission of the catalog with what the person has of it. */
export interface PersonPermission {
  readonly entry: PermissionCatalogEntry;
  readonly source: PermissionSource;
}

/**
 * What the API's evaluator (`PermissionEvaluator`) makes of a person's exceptions, for what the screen has to say before a
 * save: a denial wins over every role and takes along each permission that needs the denied one, and a given permission
 * brings the ones it needs. `held` is what the reader holds; `mayGiveAny` is `Identity.Roles.AssignPermissions`, which lifts
 * the rule that nobody gives, or gives back, what they lack.
 */
export class ExceptionRules {
  private readonly byName: ReadonlyMap<string, PersonPermission>;

  constructor(
    readonly all: readonly PersonPermission[],
    private readonly held: (permission: string) => boolean,
    private readonly mayGiveAny: boolean,
  ) {
    this.byName = new Map(all.map((p) => [p.entry.permission, p]));
  }

  /** The permissions this one needs that are denied to the person now: given alone, it would not work. */
  deniedNeeds(permission: string): readonly PermissionCatalogEntry[] {
    return this.needs(permission).filter((n) => isDenied(n.source)).map((n) => n.entry);
  }

  /** Giving it changes something and the API lets this reader do it. */
  mayGive({ entry, source }: PersonPermission): boolean {
    return !source.isGranted && (this.mayGiveAny || this.held(entry.permission)) && this.mayLift(entry.permission);
  }

  /** Ending a denial hands back all that it took away, so the reader must hold it all. */
  mayLift(permission: string): boolean {
    const own = this.byName.get(permission);
    return !own || !isDenied(own.source) || this.mayGiveAny || [own, ...this.dependents(permission)].every((p) => this.held(p.entry.permission));
  }

  /** What the person can do with this permission once its exception is cancelled, in a sentence. */
  afterCancelling({ entry, source }: PersonPermission): string {
    if (source.isLapsed) return 'انتهى هذا الاستثناء، فلا يتغير شيء بإلغائه.';
    const [denial] = this.deniedNeeds(entry.permission);
    if (denial) return `بعد الإلغاء لا يستطيعها: «${denial.labelAr}» ممنوعة عنه.`;

    // What brings it along and still works; a role counts for this one too when it gives only the other.
    const dependents = this.dependents(entry.permission);
    const works = (p: PersonPermission): boolean =>
      !isDenied(p.source) && this.needs(p.entry.permission).every((n) => n.entry.permission === entry.permission || !isDenied(n.source));
    const live = dependents.filter(works);
    const fromRoles = source.grantingRoles.length > 0;
    if (live.some((p) => p.source.grantingRoles.length > 0)) return 'بعد الإلغاء يستطيعها من أدواره.';
    const given = live.find((p) => p.source.overrideState === 'Granted' && !p.source.isLapsed);
    if (given) return `بعد الإلغاء تبقى عنده: تأتي مع «${given.entry.labelAr}».`;
    if (!fromRoles) return 'بعد الإلغاء لا يستطيعها: ليست في أدواره.';
    // The map does not say whether the role gives it by itself or through one that is denied.
    return dependents.some((p) => p.source.grantingRoles.length > 0) ? 'بعد الإلغاء يعود إلى ما في أدواره.' : 'بعد الإلغاء يستطيعها من أدواره.';
  }

  /** What works for the person now: from a role, given to them, or brought along, and not denied. */
  working(): readonly PersonPermission[] {
    return this.all.filter((p) => p.source.isGranted);
  }

  /** What a permission that works comes from: its roles, its exception, or else the given ones that bring it along. */
  comesFrom({ entry, source }: PersonPermission): string {
    const from = source.grantingRoleNamesAr.map((name) => `دور «${name}»`);
    if (isGiven(source)) from.push('استثناء');
    if (from.length) return from.join('، ');
    const bring = this.dependents(entry.permission).filter((p) => p.source.isGranted && isGiven(p.source));
    return bring.length ? `تأتي مع ${bring.map((p) => `«${p.entry.labelAr}»`).join('، ')}` : '—';
  }

  /** What is denied to the person now, each with the permissions they would have without it: those that need it. */
  denials(): readonly { readonly entry: PermissionCatalogEntry; readonly stops: readonly PermissionCatalogEntry[] }[] {
    return this.all
      .filter((p) => isDenied(p.source))
      .map(({ entry }) => ({
        entry,
        stops: this.dependents(entry.permission)
          .filter(({ source }) => !source.isGranted && !isDenied(source) && (source.grantingRoles.length > 0 || isGiven(source)))
          .map((p) => p.entry),
      }));
  }

  /** The chain of what it needs (`impliedBy` is one link). */
  private needs(permission: string): readonly PersonPermission[] {
    const chain: PersonPermission[] = [];
    let next = this.byName.get(permission)?.entry.impliedBy;
    while (next) {
      const need = this.byName.get(next);
      if (!need || chain.includes(need)) break;
      chain.push(need);
      next = need.entry.impliedBy;
    }
    return chain;
  }

  /** Every permission that needs this one. */
  private dependents(permission: string): readonly PersonPermission[] {
    return this.all.filter((p) => this.needs(p.entry.permission).some((n) => n.entry.permission === permission));
  }
}

/** The rules of one person, null until both reads are here. Joined by name: the map comes in an order of its own. */
export function exceptionRules(
  catalog: readonly PermissionCatalogEntry[] | undefined,
  map: PermissionMap | undefined,
  held: (permission: string) => boolean,
): ExceptionRules | null {
  if (!catalog || !map) return null;
  const sources = new Map(map.permissions.map((s) => [s.permission, s]));
  return new ExceptionRules(
    catalog.flatMap((entry) => {
      const source = sources.get(entry.permission);
      return source ? [{ entry, source }] : [];
    }),
    held,
    held(IdentityPermissions.Roles.AssignPermissions),
  );
}

export const permissionCountAr = (n: number): string => countAr(n, 'صلاحية واحدة', 'صلاحيتان', 'صلاحيات', 'صلاحية');

function isGiven(source: PermissionSource): boolean {
  return source.overrideState === 'Granted' && !source.isLapsed;
}

function isDenied(source: PermissionSource): boolean {
  return source.overrideState === 'Denied' && !source.isLapsed;
}
