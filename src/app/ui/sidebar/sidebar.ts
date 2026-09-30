import { Component, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AmsIcon, IconName } from '@ui/icon/icon';

export interface SidebarNavItem {
  /** The prototype's nav id (`emps`, `kpo`, `ftx`, …); rendered as the `data-nav-id` test hook (README «Testing hooks»). */
  readonly id?: string;
  readonly path: string;
  readonly label: string;
  readonly icon: IconName;
  readonly badge?: number;
}

export interface SidebarNavSection {
  readonly caption: string;
  readonly items: readonly SidebarNavItem[];
}

/** M0 — one button in the module switcher (the prototype's own `.mods` row, `MODS.filter(modVisible)`). */
export interface SidebarModule {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly icon: IconName;
}

/**
 * Ported from the prototype's .sidebar/.brand/.navwrap/.navsec/.sidefoot — presentational only;
 * `layout/`'s shell supplies the already permission-filtered sections and owns the collapse
 * state (`localStorage`), per G4.
 *
 * M0 adds the module switcher (`modules`/`activeModuleId`/`moduleSwitched`) — the prototype's own
 * `.mods` row, rendered above the active module's nav sections exactly as `renderNav()` builds it.
 * Presentational only here too: which modules are visible and which one is active is the shell's
 * own computed state, this component just renders whatever it's handed and emits a click.
 */
@Component({
  selector: 'ams-sidebar',
  imports: [RouterLink, RouterLinkActive, AmsIcon],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.scss',
  host: { style: 'display: block' },
})
export class AmsSidebar {
  readonly collapsed = input(false);
  readonly sections = input.required<readonly SidebarNavSection[]>();
  readonly modules = input<readonly SidebarModule[]>([]);
  readonly activeModuleId = input<string>('');
  readonly userName = input<string>('');
  readonly userRole = input<string>('');
  readonly collapseToggled = output<void>();
  readonly moduleSwitched = output<string>();
}
