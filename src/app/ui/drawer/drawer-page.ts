import { Directive, forwardRef, InjectionToken, input, Signal, TemplateRef } from '@angular/core';

export interface DrawerTab {
  readonly id: string;
  readonly label: string;
}

/**
 * D3 (design v2, «a page with the tabs of today's drawer»): a detail page (`/employees/:id`, the roles pane, …) wraps one
 * of today's drawer components in an element carrying `amsDrawerPage`, and that drawer renders **inline** — no scrim,
 * no header (the page has its own), the tabs as the v2 tab strip — so every tab, action and form of the drawer is the
 * page's, unchanged. `extraTabs` / `extra` add the page's own tabs after the drawer's (e.g. the per-employee
 * overrides); while one is active the drawer body is empty and `extra` renders with the tab id. Only the first drawer
 * inside the wrapper is inline — a drawer opened from inside it stays an overlay.
 */
export interface DrawerPageHost {
  readonly extraTabs: Signal<readonly DrawerTab[]>;
  readonly extra: Signal<TemplateRef<{ $implicit: string }> | null | undefined>;
}

export const AMS_DRAWER_PAGE = new InjectionToken<DrawerPageHost | null>('AMS_DRAWER_PAGE');

@Directive({
  selector: '[amsDrawerPage]',
  providers: [{ provide: AMS_DRAWER_PAGE, useExisting: forwardRef(() => AmsDrawerPage) }],
})
export class AmsDrawerPage implements DrawerPageHost {
  readonly extraTabs = input<readonly DrawerTab[]>([]);
  readonly extra = input<TemplateRef<{ $implicit: string }> | null>(null);
}
