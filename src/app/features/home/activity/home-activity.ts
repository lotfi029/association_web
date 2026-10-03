import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { formatInstantCairo } from '@core/date/date';
import { ActivityItem } from '@data/reference/discovery-api.service';

/**
 * Home «آخر النشاط» (D8, DA-3): the rows of `GET /api/activity` — each source already filtered by the caller's
 * permissions and scope on the server. A row links to the record (`Link` is a web URL whose `?open=` opens it).
 */
@Component({
  selector: 'app-home-activity',
  imports: [RouterLink],
  template: `
    <section class="panel" aria-labelledby="home-activity-h" data-testid="home-activity">
      <h2 id="home-activity-h">آخر النشاط</h2>
      @if (rows().length) {
        <ul class="act">
          @for (a of rows(); track a.id) {
            <li>
              <a [routerLink]="a.path" [queryParams]="a.query">{{ a.text }}</a>
              <small>{{ a.who }} · <span class="num">{{ a.when }}</span></small>
            </li>
          }
        </ul>
      } @else {
        <p class="act__empty">لا نشاط حديث في نطاقك.</p>
      }
    </section>
  `,
  styleUrl: './home-activity.scss',
  host: { style: 'display: contents' },
})
export class HomeActivity {
  readonly items = input.required<readonly ActivityItem[]>();

  protected readonly rows = computed(() =>
    this.items().map((a, i) => {
      const u = new URL(a.link, 'http://ams.local');
      return {
        id: `${i}:${a.atUtc}`,
        text: a.textAr,
        who: a.actorNameAr ?? 'النظام',
        when: formatInstantCairo(a.atUtc),
        path: u.pathname,
        query: Object.fromEntries(u.searchParams.entries()),
      };
    }),
  );
}
