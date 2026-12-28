import { Component, computed, input, output, signal } from '@angular/core';
import { enumLabel } from '@util/enum-labels';
import { AmsButton } from '@ui/button/button';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { AmsRovingRadio } from '@ui/roving/roving-radio';
import { AmsIcon } from '@ui/icon/icon';
import { AmsSegmented, SegmentOption } from '@ui/segmented/segmented';

export type PermissionMatrixState = 'inherited' | 'granted' | 'denied';
export type PermissionMatrixMode = 'tri' | 'boolean';

/** Structural mirror of the API's `PermissionCatalogEntry` — declared here, not imported from a
 * feature, so `ui/` stays feature-free (`ui → ui|util` only, G1's boundary). */
export interface PermissionMatrixEntry {
  readonly permission: string;
  readonly module: string;
  readonly entity: string;
  readonly action: string;
  readonly labelAr: string;
  readonly isDangerous: boolean;
  readonly impliedBy?: string | null;
}

export interface PermissionMatrixBadge {
  readonly text: string;
  readonly variant: PillVariant;
}

/** Per-row view state — the feature computes this; this component only draws it. */
export interface PermissionMatrixRow {
  readonly state: PermissionMatrixState;
  /** A dot at the row's inline-start marking an unsaved change. */
  readonly dirty?: boolean;
  /** Disables the whole control (own row — nothing can be changed at all). */
  readonly locked?: boolean;
  /** Tri-mode only: disables just the "سماح" segment, leaving "وراثة"/"منع" enabled. Grant and
   * deny are gated differently server-side (`GrantOverrideHandler`/`ApplyOverrideBatchHandler`
   * refuse granting a permission the actor doesn't hold themselves, unless they hold
   * `Identity.Roles.AssignPermissions` — `DenyOverrideHandler` has no such check, denying beyond
   * your own permissions is not an escalation) — a whole-row lock would incorrectly also block a
   * deny the server would accept. */
  readonly grantLocked?: boolean;
  readonly lockedReason?: string;
  /** Meta line under the label — granting roles, implication, lapsed note. */
  readonly note?: string;
  readonly badges?: readonly PermissionMatrixBadge[];
}

export interface PermissionMatrixChange {
  readonly permission: string;
  readonly state: PermissionMatrixState;
}

/** Which rows the view shows: every row, only the set ones (granted / denied), only the unsaved ones. */
export type PermissionMatrixView = 'all' | 'set' | 'dirty';

interface GroupCounts {
  readonly total: number;
  readonly granted: number;
  readonly denied: number;
  readonly dirty: number;
}

interface EntityGroup {
  readonly key: string;
  readonly entity: string;
  /** W0: the Arabic caption (`util/enum-labels.ts` `permissionEntity`), never the raw Latin entity name. */
  readonly label: string;
  readonly entries: readonly PermissionMatrixEntry[];
  readonly counts: GroupCounts;
}

interface ModuleGroup {
  readonly module: string;
  readonly label: string;
  readonly entities: readonly EntityGroup[];
  readonly entries: readonly PermissionMatrixEntry[];
  readonly counts: GroupCounts;
}

/**
 * H4/H5's shared catalog renderer — grouped module -> entity -> row, either a plain boolean
 * checkbox (H4's role permission editor: a role either grants a permission or it doesn't, no
 * deny/expiry concept) or a tri-state segmented control (H5's per-employee override matrix:
 * inherited / granted / denied — "inherited" is a real choice, not an absence, which a checkbox
 * cannot express). Purely presentational — no HttpClient, no PermissionService, no knowledge of
 * roles, overrides or reasons; the feature computes `rows` and reacts to `stateChanged`.
 *
 * Deliberately not `ams-table`: no grouping (rows is a flat array), the 900px card-switch applies
 * `text-overflow:ellipsis;white-space:nowrap` to every value (would clip a control plus its meta
 * line to one line on every phone), and `min-width:760px` forces horizontal scroll on what is
 * logically a label-plus-control pair. The `.rows`/`.row` flex idiom already used elsewhere in
 * this app is the right shape here — logical properties only, RTL-correct by construction.
 */
@Component({
  selector: 'ams-permission-matrix',
  imports: [AmsRovingRadio, AmsButton, AmsPill, AmsIcon, AmsSegmented],
  templateUrl: './permission-matrix.html',
  styleUrl: './permission-matrix.scss',
  host: { class: 'ams-pm', style: 'display: block' },
})
export class AmsPermissionMatrix {
  readonly catalog = input.required<readonly PermissionMatrixEntry[]>();
  /** Keyed by `permission` — a Map, never an array: the catalog is alphabetical, an employee's
   * permission map is registry-ordered: zipping by index would silently mislabel rows. */
  readonly rows = input.required<ReadonlyMap<string, PermissionMatrixRow>>();
  readonly mode = input<PermissionMatrixMode>('tri');
  readonly readOnly = input(false);
  readonly filterText = input('');
  /** Renders a "لماذا؟" button per row — H5 only. */
  readonly explainable = input(false);
  /** The one row currently expanded; its projected content renders beneath it. */
  readonly expandedPermission = input<string | null>(null);

  readonly stateChanged = output<PermissionMatrixChange>();
  readonly explainRequested = output<string>();
  readonly expandToggled = output<string>();

  /** Option A: modules and their entity groups open and close; everything starts closed. */
  private readonly openModules = signal<ReadonlySet<string>>(new Set());
  private readonly openEntities = signal<ReadonlySet<string>>(new Set());
  protected readonly view = signal<PermissionMatrixView>('all');

  protected readonly viewOptions = computed<readonly SegmentOption[]>(() => [
    { value: 'all', label: 'الكل' },
    { value: 'set', label: this.mode() === 'boolean' ? 'الممنوحة' : 'المحدّدة' },
    { value: 'dirty', label: 'المعدّلة' },
  ]);

  protected show(view: string): void {
    this.view.set(view === 'set' || view === 'dirty' ? view : 'all');
  }

  /** A search or a narrowed view shows every matching group open - nothing hides behind a closed heading. */
  protected readonly forceOpen = computed(() => this.filterText().trim() !== '' || this.view() !== 'all');

  protected readonly groups = computed<readonly ModuleGroup[]>(() => {
    const filter = this.filterText().trim().toLowerCase();
    const view = this.view();
    const filtered = this.catalog().filter((e) => {
      if (filter && !e.labelAr.toLowerCase().includes(filter) && !e.permission.toLowerCase().includes(filter)) return false;
      if (view === 'set') return this.rowFor(e.permission).state !== 'inherited';
      if (view === 'dirty') return !!this.rowFor(e.permission).dirty;
      return true;
    });

    const byModule = new Map<string, Map<string, PermissionMatrixEntry[]>>();
    for (const entry of filtered) {
      let entities = byModule.get(entry.module);
      if (!entities) {
        entities = new Map();
        byModule.set(entry.module, entities);
      }
      const list = entities.get(entry.entity) ?? [];
      list.push(entry);
      entities.set(entry.entity, list);
    }

    return [...byModule.entries()].map(([module, entities]) => {
      const entityGroups = [...entities.entries()].map(([entity, entries]) => ({
        key: `${module}.${entity}`,
        entity,
        label: enumLabel('permissionEntity', `${module}.${entity}`),
        entries,
        counts: this.countOf(entries),
      }));
      const entries = entityGroups.flatMap((g) => g.entries);
      return { module, label: enumLabel('permissionModule', module), entities: entityGroups, entries, counts: this.countOf(entries) };
    });
  });

  /** The bulk buttons act on what the view shows, minus the rows that can't take the state. */
  protected bulkTargets(entries: readonly PermissionMatrixEntry[], state: PermissionMatrixState): readonly string[] {
    return entries
      .filter((e) => {
        const row = this.rowFor(e.permission);
        if (row.locked || row.state === state) return false;
        return !(state === 'granted' && row.grantLocked);
      })
      .map((e) => e.permission);
  }

  protected setAll(entries: readonly PermissionMatrixEntry[], state: PermissionMatrixState): void {
    if (this.readOnly()) return;
    for (const permission of this.bulkTargets(entries, state)) this.stateChanged.emit({ permission, state });
  }

  protected isModuleOpen(group: ModuleGroup): boolean {
    return this.forceOpen() || this.openModules().has(group.module) || this.holdsExpanded(group.entries);
  }

  protected isEntityOpen(group: EntityGroup): boolean {
    return this.forceOpen() || this.openEntities().has(group.key) || this.holdsExpanded(group.entries);
  }

  protected toggleModule(group: ModuleGroup): void {
    const open = this.isModuleOpen(group);
    this.openModules.update((s) => toggled(s, group.module, !open));
    // Opening a module opens its groups too, so one tap shows the rows.
    if (!open) this.openEntities.update((s) => withAll(s, group.entities.map((g) => g.key)));
  }

  protected toggleEntity(group: EntityGroup): void {
    const open = this.isEntityOpen(group);
    this.openEntities.update((s) => toggled(s, group.key, !open));
  }

  protected openAll(): void {
    const groups = this.groups();
    this.openModules.set(new Set(groups.map((g) => g.module)));
    this.openEntities.set(new Set(groups.flatMap((g) => g.entities.map((e) => e.key))));
  }

  protected closeAll(): void {
    this.openModules.set(new Set());
    this.openEntities.set(new Set());
  }

  /** The heading summary: «n من N» for a role; the overrides and the total for an employee. */
  protected summary(counts: GroupCounts): string {
    if (this.mode() === 'boolean') return `${counts.granted} من ${counts.total}`;
    const parts: string[] = [];
    if (counts.granted) parts.push(`${counts.granted} سماح`);
    if (counts.denied) parts.push(`${counts.denied} منع`);
    parts.push(`${counts.total} صلاحية`);
    return parts.join(' · ');
  }

  private holdsExpanded(entries: readonly PermissionMatrixEntry[]): boolean {
    const expanded = this.expandedPermission();
    return expanded !== null && entries.some((e) => e.permission === expanded);
  }

  private countOf(entries: readonly PermissionMatrixEntry[]): GroupCounts {
    let granted = 0;
    let denied = 0;
    let dirty = 0;
    for (const e of entries) {
      const row = this.rowFor(e.permission);
      if (row.state === 'granted') granted++;
      else if (row.state === 'denied') denied++;
      if (row.dirty) dirty++;
    }
    return { total: entries.length, granted, denied, dirty };
  }

  protected rowFor(permission: string): PermissionMatrixRow {
    return this.rows().get(permission) ?? { state: 'inherited' };
  }

  protected labelFor(permission: string): string {
    return this.catalog().find((e) => e.permission === permission)?.labelAr ?? permission;
  }

  protected setState(permission: string, state: PermissionMatrixState): void {
    const row = this.rowFor(permission);
    if (this.readOnly() || row.locked) return;
    if (state === 'granted' && row.grantLocked) return;
    this.stateChanged.emit({ permission, state });
  }

  protected toggleBoolean(permission: string): void {
    const current = this.rowFor(permission).state;
    this.setState(permission, current === 'granted' ? 'inherited' : 'granted');
  }
}

function toggled(set: ReadonlySet<string>, key: string, on: boolean): ReadonlySet<string> {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
}

function withAll(set: ReadonlySet<string>, keys: readonly string[]): ReadonlySet<string> {
  const next = new Set(set);
  for (const k of keys) next.add(k);
  return next;
}
