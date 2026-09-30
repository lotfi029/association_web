import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { longDateCairo } from '@core/date/date';
import { IA_GROUPS, IaPage, pageAllowed, pageLink } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsIcon } from '@ui/icon/icon';

/**
 * D1 (design v2, N2): «الرئيسية» — where every signed-in role lands. The hero (artboard Main) greets the user by the
 * token's own `name` (not `/employees/me`, which needs HR — D-9) with today's Cairo date, and «إجراءات سريعة» lists the
 * pages this user may open, group by group. D2 adds the attention list, today's KPIs and the inline actions; nothing
 * here is demo data.
 */
@Component({
  selector: 'app-home-page',
  imports: [RouterLink, AmsIcon],
  template: `
    <section class="home-hero" aria-labelledby="home-greeting">
      <span class="home-hero__deco home-hero__deco--a" aria-hidden="true"></span>
      <span class="home-hero__deco home-hero__deco--b" aria-hidden="true"></span>
      <div class="home-hero__text">
        <span class="home-hero__date">{{ today }}</span>
        <h1 id="home-greeting">مرحبًا، {{ name() }}</h1>
        <p>اختر من الإجراءات أدناه أو من القائمة الجانبية.</p>
      </div>
    </section>

    <section class="panel" aria-labelledby="home-quick">
      <h2 id="home-quick">إجراءات سريعة</h2>
      @for (group of groups(); track group.label) {
        <div class="home-quick">
          @if (group.label) {
            <span class="home-quick__group">{{ group.label }}</span>
          }
          <div class="home-quick__grid">
            @for (page of group.pages; track page.id) {
              <a class="home-quick__item" [routerLink]="page.link.path" [queryParams]="page.link.query" [attr.data-quick-id]="page.id">
                <span class="home-quick__icon"><ams-icon [name]="page.icon" [size]="18" /></span>
                {{ page.title ?? page.label }}
              </a>
            }
          </div>
        </div>
      }
    </section>
  `,
  styleUrl: './home-page.scss',
  host: { class: 'home' },
})
export class HomePage {
  private readonly permissions = inject(PermissionService);

  protected readonly today = longDateCairo(true);
  protected readonly name = computed(() => this.permissions.displayName() || 'بك');

  protected readonly groups = computed(() => {
    const has = (p: string) => this.permissions.has(p);
    return IA_GROUPS.map((g) => ({
      label: g.id ? g.label : 'عام',
      pages: g.pages.filter((p: IaPage) => pageAllowed(p, has)).map((p) => ({ ...p, link: pageLink(p, has) })),
    })).filter((g) => g.pages.length > 0);
  });
}
