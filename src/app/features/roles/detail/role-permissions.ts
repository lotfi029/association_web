import { Component, OnInit, computed, inject, input, signal, type TemplateRef, viewChild } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { IdentityPermissions } from '@core/permissions/permissions';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsField } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { countAr } from '@util/date';
import { enumLabel, roleLabel } from '@util/enum-labels';
import { NARROW_QUERY, mediaSignal } from '@util/media';
import { PERMISSION_MODULES, permissionMatches, permissionModuleAr } from '@util/permission-modules';
import { RolePermissionChanges } from '../form/role-permission-changes';
import type { PermissionCatalogEntry, RoleDetail, RoleMember } from '../models/role.model';
import { allowedBy, broughtAlong, comparePermissions } from '../permission-sets';
import { CHANGE_TIMING, isAdminRole, reachAr } from '../role-words';
import { RoleApiService } from '../services/role-api.service';
import { roleWriter } from '../services/role-writer';

/** One permission as its row shows it. */
interface Row {
  readonly entry: PermissionCatalogEntry;
  readonly given: boolean;
  /** Under its name: what it comes with, or why it cannot be changed here. */
  readonly note: string | null;
  readonly locked: boolean;
  readonly change: 'added' | 'removed' | null;
}

/** What the module's one button does to all of it that is on screen. */
interface Bulk {
  readonly label: string;
  readonly next: ReadonlySet<string>;
}

interface ModuleView {
  readonly label: string;
  readonly held: number;
  readonly total: number;
  readonly groups: readonly { readonly label: string; readonly rows: readonly Row[] }[];
  readonly bulk: Bulk | null;
}

type List = 'all' | 'given' | 'changed';

/**
 * The permissions of a role, edited on its page only (association_docs#184): the modules in a list at the side with one shown
 * at a time, or one under the other where the app has its phone frame. Changes wait here until they are saved, and what is
 * counted, listed and confirmed is their effect (`comparePermissions`), never the ticks.
 *
 * The rules of the API's `SetRolePermissionsHandler` are said before a save: the Admin role keeps the permission that manages
 * permissions; who lacks that permission gives only what they hold, adds nothing to a role of their own, and cannot save a
 * role that has a permission they lack.
 */
@Component({
  selector: 'app-role-permissions',
  imports: [AmsButton, AmsConfirmDialog, AmsField, AmsIcon, AmsOpener, AmsPill, AmsSegmented, RolePermissionChanges],
  templateUrl: './role-permissions.html',
  styleUrl: './role-permissions.scss',
  host: { '(window:beforeunload)': 'onClosing($event)' },
})
export class RolePermissions implements OnInit {
  private readonly api = inject(RoleApiService);
  private readonly writer = roleWriter();
  private readonly permissions = inject(PermissionService);

  readonly role = input.required<RoleDetail>();
  readonly catalog = input.required<readonly PermissionCatalogEntry[]>();
  /** Null while they load, or when they did not. */
  readonly members = input.required<readonly RoleMember[] | null>();

  protected readonly canEdit = computed(() => this.permissions.has(IdentityPermissions.Roles.Update));
  private readonly givesAny = computed(() => this.permissions.has(IdentityPermissions.Roles.AssignPermissions));
  private readonly isMember = computed(() => {
    const me = this.permissions.employeeId();
    return !!me && !!this.members()?.some((m) => m.employeeId === me);
  });

  // ─── what the role has, and what was changed ──────────────────────────────────────────
  private readonly stored = computed<ReadonlySet<string>>(() => new Set(this.role().permissions));
  /** What was given and taken away here; null while nothing was touched. Never the whole set: when the role is read again with
   * someone else's change in it, that change stays under these. */
  private readonly draft = signal<{ readonly added: ReadonlySet<string>; readonly removed: ReadonlySet<string> } | null>(null);
  private readonly given = computed<ReadonlySet<string>>(() => {
    const [stored, draft] = [this.stored(), this.draft()];
    return draft ? new Set([...[...stored].filter((p) => !draft.removed.has(p)), ...draft.added]) : stored;
  });
  private readonly allowed = computed(() => allowedBy(this.given(), this.catalog()));
  protected readonly changes = computed(() => comparePermissions(this.stored(), this.given(), this.catalog()));
  readonly changeCount = computed(() => this.changes().added.length + this.changes().removed.length);
  protected readonly changedText = computed(() => {
    const n = this.changeCount();
    return n === 1 ? 'تغيير واحد لم يُحفظ' : n === 2 ? 'تغييران لم يُحفظا' : `${countAr(n, 'تغيير', 'تغييران', 'تغييرات', 'تغييرًا')} لم ${n % 100 >= 3 && n % 100 <= 10 ? 'تُحفظ' : 'يُحفظ'}`;
  });

  /** Each permission that another one of the role brings along, with the name of that one. */
  private readonly broughtBy = computed<ReadonlyMap<string, string>>(() => {
    const brings = broughtAlong(this.catalog());
    const by = new Map<string, string>();
    for (const { permission, labelAr } of this.catalog()) {
      if (!this.given().has(permission)) continue;
      for (const p of brings(permission)) if (!by.has(p)) by.set(p, labelAr);
    }
    return by;
  });

  // ─── the modules ──────────────────────────────────────────────────────────────────────
  protected readonly search = signal('');
  protected readonly list = signal<List>('all');
  protected readonly lists = computed<readonly SegmentOption[]>(() => [
    { value: 'all' satisfies List, label: 'الكل' },
    { value: 'given' satisfies List, label: 'الممنوحة', count: this.allowed().size },
    ...(this.canEdit() ? [{ value: 'changed' satisfies List, label: 'المعدّلة الآن', count: this.changeCount() }] : []),
  ]);
  /** A search or a list goes over every module: what it finds is never behind another one. */
  protected readonly narrowed = computed(() => !!this.search().trim() || this.list() !== 'all');

  protected readonly modules = computed<readonly ModuleView[]>(() => {
    const byModule = new Map<string, PermissionCatalogEntry[]>(PERMISSION_MODULES.map((m) => [m.label, []]));
    for (const entry of this.catalog()) {
      const label = permissionModuleAr(entry);
      byModule.set(label, [...(byModule.get(label) ?? []), entry]);
    }
    return [...byModule]
      .filter(([, entries]) => entries.length > 0)
      .map(([label, entries]) => {
        const rows = entries.map((e) => this.rowOf(e)).filter((r) => this.isListed(r));
        return { label, held: entries.filter((e) => this.allowed().has(e.permission)).length, total: entries.length, groups: grouped(rows), bulk: this.bulkOf(rows) };
      });
  });

  protected readonly stacked = mediaSignal(NARROW_QUERY);
  /** The module shown beside the list, and the ones open where they are stacked. */
  protected readonly module = signal('');
  private readonly opened = signal<ReadonlySet<string>>(new Set());
  protected readonly shown = computed(() => {
    if (this.narrowed()) return this.modules().filter((m) => m.groups.length > 0);
    return this.stacked() ? this.modules() : this.modules().filter((m) => m.label === this.module());
  });

  /** Opens on the module the role has most of, once: it does not move while the role is edited. */
  ngOnInit(): void {
    const [first, ...rest] = this.modules();
    if (!first) return;
    const { label } = rest.reduce((most, m) => (m.held > most.held ? m : most), first);
    this.module.set(label);
    this.opened.set(new Set([label]));
  }

  protected isOpen(label: string): boolean {
    return !this.stacked() || this.narrowed() || this.opened().has(label);
  }

  protected toggleModule(label: string): void {
    this.opened.update((s) => (s.has(label) ? new Set([...s].filter((l) => l !== label)) : new Set([...s, label])));
  }

  protected pickList(list: string): void {
    this.list.set(list as List);
  }

  /** The whole module: what narrowed the page is over. */
  protected pickModule(label: string): void {
    this.search.set('');
    this.list.set('all');
    this.module.set(label);
  }

  private isListed({ entry, given, change }: Row): boolean {
    if (this.list() === 'given' && !given) return false;
    if (this.list() === 'changed' && !change) return false;
    return permissionMatches(entry, this.search());
  }

  private rowOf(entry: PermissionCatalogEntry): Row {
    const given = this.allowed().has(entry.permission);
    const by = this.broughtBy().get(entry.permission);
    const lock = !this.canEdit() ? null : this.isKept(entry.permission) ? 'لا يفقدها دور «مدير النظام»' : given ? null : this.whyNotGiven(entry.permission);
    const { added, removed } = this.changes();
    return {
      entry,
      given,
      note: lock ?? (by ? `تأتي مع «${by}»` : null),
      locked: !this.canEdit() || !!lock || !!by,
      change: added.includes(entry) ? 'added' : removed.includes(entry) ? 'removed' : null,
    };
  }

  /** The Admin role never loses the permission that manages permissions. */
  private isKept(permission: string): boolean {
    return isAdminRole(this.role()) && permission === IdentityPermissions.Roles.AssignPermissions && this.given().has(permission);
  }

  /** Why the API would refuse to add it; giving back what was only taken away here is no addition. */
  private whyNotGiven(permission: string): string | null {
    if (this.givesAny() || this.stored().has(permission)) return null;
    if (this.isMember()) return 'لا يمكنك إضافة صلاحية إلى دور تنتمي إليه دون امتلاك صلاحية إسناد الصلاحيات.';
    return this.permissions.has(permission) ? null : 'لا تملك هذه الصلاحية بنفسك، ولا تملك صلاحية إسناد الصلاحيات.';
  }

  // ─── changing ─────────────────────────────────────────────────────────────────────────
  protected toggle({ entry, given }: Row): void {
    const next = new Set(this.given());
    if (given) next.delete(entry.permission);
    else next.add(entry.permission);
    this.changeTo(next);
  }

  protected applyAll(bulk: Bulk): void {
    this.changeTo(bulk.next);
  }

  private changeTo(next: ReadonlySet<string>): void {
    const stored = this.stored();
    this.draft.set({ added: new Set([...next].filter((p) => !stored.has(p))), removed: new Set([...stored].filter((p) => !next.has(p))) });
  }

  protected undo(): void {
    this.draft.set(null);
  }

  /** Nothing waits any more, and the page is back on every permission: they were saved, or the role was restored. */
  discard(): void {
    this.draft.set(null);
    this.list.set('all');
  }

  /** Gives what is missing among the rows; with nothing left to give, takes away what can be. */
  private bulkOf(rows: readonly Row[]): Bulk | null {
    if (!this.canEdit()) return null;
    const missing = rows.filter((r) => !r.given && !r.locked).map((r) => r.entry.permission);
    if (missing.length) return { label: 'منح الكل', next: new Set([...this.given(), ...missing]) };

    const going = new Set(rows.map((r) => r.entry.permission).filter((p) => !this.isKept(p)));
    const rest = [...this.given()].filter((p) => !going.has(p));
    // One that stays because another brings it keeps its own tick too, so taking the other away later does not take both.
    const staying = allowedBy(rest, this.catalog());
    const next = new Set([...this.given()].filter((p) => !going.has(p) || staying.has(p)));
    return staying.size < this.allowed().size ? { label: 'إلغاء الكل', next } : null;
  }

  /** What waits, with its two buttons; it draws nothing while nothing does. The page shows it under its content. */
  readonly saveBar = viewChild<TemplateRef<unknown>>('saveBar');

  // ─── saving ───────────────────────────────────────────────────────────────────────────
  protected readonly confirming = signal(false);
  readonly saving = signal(false);
  protected readonly refusal = signal<string | null>(null);

  protected readonly roleName = computed(() => roleLabel(this.role().name, this.role().nameAr));
  protected readonly timing = CHANGE_TIMING;
  protected readonly reach = computed(() => reachAr(this.members()?.length ?? null));
  /** What the API would refuse whatever was changed. */
  protected readonly barrier = computed(() =>
    this.givesAny() || [...this.given()].every((p) => this.permissions.has(p)) ? null : 'لا يمكنك حفظ هذا الدور: فيه صلاحيات لا تملكها أنت.',
  );

  protected ask(): void {
    if (this.barrier()) return;
    this.refusal.set(null);
    this.confirming.set(true);
  }

  /** The API takes the whole set, never what changed. */
  protected async save(): Promise<void> {
    // The role may have been read again since the question was asked.
    const barrier = this.barrier();
    if (barrier) {
      this.refusal.set(barrier);
      return;
    }
    const given = [...this.given()];
    const role = this.role();
    this.saving.set(true);
    this.refusal.set(null);
    const refusal = await this.writer.send(this.api.setPermissions(role, given), { roleId: role.id, given }, { done: 'حفظ الصلاحيات تم', said: 'حُفظت صلاحيات الدور.' });
    if (this.writer.gone) return;
    this.saving.set(false);
    if (refusal) {
      this.refusal.set(refusal.text);
      return;
    }
    this.discard();
    this.confirming.set(false);
  }

  // ─── leaving ──────────────────────────────────────────────────────────────────────────
  // Inside the app the page asks, with what else waits on it (`RoleDetailView.mayLeave`).
  /** Closing the tab and a reload are the browser's own way out, with its own question. */
  protected onClosing(event: Event): void {
    if (this.changeCount() > 0) event.preventDefault();
  }
}

function entityAr(entry: PermissionCatalogEntry): string {
  return enumLabel('permissionEntity', `${entry.module}.${entry.entity}`);
}

function grouped(rows: readonly Row[]): ModuleView['groups'] {
  const groups = new Map<string, Row[]>();
  for (const row of rows) groups.set(entityAr(row.entry), [...(groups.get(entityAr(row.entry)) ?? []), row]);
  return [...groups].map(([label, own]) => ({ label, rows: own }));
}
