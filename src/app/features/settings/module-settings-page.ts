import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IA_GROUPS, MODULE_SETTINGS_PAGES, pageAllowed, tabAllowed } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPageFrame } from '@ui/page-frame/page-frame';

/** How many of a page's sections its line names. */
const NAMED = 4;

/**
 * «إعدادات الوحدات» (`/settings?s=modules`): each module's settings stay in the module, and this section links to them. A
 * link shows only to who may open its page, and its line names only the sections they would find there.
 */
@Component({
  selector: 'app-module-settings-page',
  imports: [RouterLink, AmsCard, AmsEmpty, AmsIcon, AmsPageFrame],
  template: `
    <ams-page-frame>
    <p class="ms-intro">لكل وحدة إعداداتها داخلها. من هنا تصل إليها مباشرة.</p>
    <ams-card [flush]="true">
      <ul class="ms-list" data-testid="module-settings">
        @for (m of modules(); track m.id) {
          <li>
            <a class="ms-link" [routerLink]="m.path" [attr.data-module]="m.id">
              <ams-icon class="ms-link__icon" [name]="m.icon" [size]="22" />
              <span class="ms-link__text">
                <strong>{{ m.label }}</strong>
                <span>{{ m.holds }}</span>
              </span>
              <ams-icon name="chevronL" [size]="18" />
            </a>
          </li>
        } @empty {
          <li><ams-empty message="لا توجد وحدة يمكنك فتح إعداداتها." /></li>
        }
      </ul>
    </ams-card>
    </ams-page-frame>
  `,
  styleUrl: './module-settings-page.scss',
})
export class ModuleSettingsPage {
  private readonly permissions = inject(PermissionService);
  private readonly has = (p: string): boolean => this.permissions.has(p);

  protected readonly modules = computed(() =>
    MODULE_SETTINGS_PAGES.flatMap((id) => {
      const group = IA_GROUPS.find((g) => g.pages.some((p) => p.id === id));
      const page = group?.pages.find((p) => p.id === id);
      if (!group || !page || !pageAllowed(page, this.has)) return [];
      const sections = page.tabs.filter((t) => tabAllowed(t, this.has)).map((t) => t.label);
      const holds = sections.slice(0, NAMED).join('، ') + (sections.length > NAMED ? '، وغيرها' : '');
      return [{ id, label: group.label, icon: group.icon, path: page.path, holds }];
    }),
  );
}
