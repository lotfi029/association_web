import { Component, computed, input, output } from '@angular/core';
import { enumLabel } from '@util/enum-labels';
import { AmsButton } from '@ui/button/button';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { AmsRovingRadio } from '@ui/roving/roving-radio';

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

interface EntityGroup {
  readonly entity: string;
  /** W0: the Arabic caption (`util/enum-labels.ts` `permissionEntity`), never the raw Latin entity name. */
  readonly label: string;
  readonly entries: readonly PermissionMatrixEntry[];
}

interface ModuleGroup {
  readonly module: string;
  readonly label: string;
  readonly entities: readonly EntityGroup[];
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
  imports: [AmsRovingRadio, AmsButton, AmsPill],
  templateUrl: './permission-matrix.html',
  styleUrl: './permission-matrix.scss',
  host: { style: 'display: block' },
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

  protected readonly groups = computed<readonly ModuleGroup[]>(() => {
    const filter = this.filterText().trim().toLowerCase();
    const filtered = filter
      ? this.catalog().filter(
          (e) => e.labelAr.toLowerCase().includes(filter) || e.permission.toLowerCase().includes(filter),
        )
      : this.catalog();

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

    return [...byModule.entries()].map(([module, entities]) => ({
      module,
      label: enumLabel('permissionModule', module),
      entities: [...entities.entries()].map(([entity, entries]) => ({
        entity,
        label: enumLabel('permissionEntity', `${module}.${entity}`),
        entries,
      })),
    }));
  });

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
