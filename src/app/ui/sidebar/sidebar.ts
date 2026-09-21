import { Component, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AmsIcon, IconName } from '@ui/icon/icon';

export interface SidebarNavItem {
  readonly path: string;
  readonly label: string;
  readonly icon: IconName;
  readonly badge?: number;
}

export interface SidebarNavSection {
  readonly caption: string;
  readonly items: readonly SidebarNavItem[];
}

/**
 * Ported from the prototype's .sidebar/.brand/.navwrap/.navsec/.sidefoot — presentational only;
 * `layout/`'s shell supplies the already permission-filtered sections and owns the collapse
 * state (`localStorage`), per G4.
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
  readonly userName = input<string>('');
  readonly userRole = input<string>('');
  readonly collapseToggled = output<void>();
}
