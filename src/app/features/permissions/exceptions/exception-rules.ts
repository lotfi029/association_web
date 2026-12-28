import type { PermissionCatalogEntry, PermissionSource } from '../models/permission.model';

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

function isDenied(source: PermissionSource): boolean {
  return source.overrideState === 'Denied' && !source.isLapsed;
}
