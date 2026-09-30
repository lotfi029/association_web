import { Component, computed, effect, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AmsIcon, IconName } from '@ui/icon/icon';

export interface SidebarPageLink {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly path: string;
  readonly query: Record<string, string> | null;
  readonly badge: number | null;
}

export interface SidebarGroupLinks {
  /** `data-mod-id`; `null` for the root items. */
  readonly id: string | null;
  readonly label: string;
  readonly icon: IconName;
  readonly pages: readonly SidebarPageLink[];
}

/**
 * D1 (design v2): the one dark sidebar, ported from `design/v2/Sidebar.dc.html` — 256px on `--side-bg`, the 84px brand
 * header, «الرئيسية» with its badge, «الوحدات» and the five collapsible module groups (the active one opens on its own,
 * gold header, chevron turned), «التقارير» / «الإعدادات» at the root, and the user card with sign-out at the bottom.
 * The active page is white with `aria-current="page"`. Every group's links stay in the DOM (a collapsed group's are
 * `hidden`), so `data-nav-id` lists the user's whole nav. `rail` = the < 1200px icon strip; `open` = the < 900px drawer.
 */
@Component({
  selector: 'app-sidebar',
  imports: [RouterLink, AmsIcon],
  templateUrl: './app-sidebar.html',
  styleUrl: './app-sidebar.scss',
  host: {
    class: 'app-sidebar',
    '[class.app-sidebar--open]': 'open()',
  },
})
export class AppSidebar {
  readonly home = input.required<SidebarPageLink>();
  readonly groups = input.required<readonly SidebarGroupLinks[]>();
  readonly activePageId = input<string | null>(null);
  readonly userName = input('');
  readonly userRole = input('');
  readonly open = input(false);
  readonly signedOut = output<void>();
  readonly navigated = output<void>();

  /** Groups the user opened or closed by hand; the active page's group is open unless closed by hand. */
  private readonly toggled = signal<Record<string, boolean>>({});

  protected readonly modules = computed(() => this.groups().filter((g) => g.id !== null));
  protected readonly roots = computed(() => this.groups().filter((g) => g.id === null).flatMap((g) => g.pages));

  protected readonly activeGroupId = computed(() => {
    const id = this.activePageId();
    return this.modules().find((g) => g.pages.some((p) => p.id === id))?.id ?? null;
  });

  protected readonly initials = computed(() =>
    this.userName()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join(' '),
  );

  constructor() {
    // Navigating into another module re-opens it (a hand-closed state belongs to the page it was closed on).
    effect(() => {
      const active = this.activeGroupId();
      if (active) this.toggled.update((t) => ({ ...t, [active]: true }));
    });
  }

  protected isOpen(id: string): boolean {
    return this.toggled()[id] ?? false;
  }

  protected toggle(id: string): void {
    this.toggled.update((t) => ({ ...t, [id]: !this.isOpen(id) }));
  }

  protected groupBadge(group: SidebarGroupLinks): number {
    return group.pages.reduce((sum, p) => sum + (p.badge ?? 0), 0);
  }
}
