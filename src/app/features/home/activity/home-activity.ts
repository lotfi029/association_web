import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatInstantCairo } from '@core/date/date';
import { DiscoveryApiService } from '@data/reference/discovery-api.service';
import { AmsCard } from '@ui/card/card';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { safeRxResource } from '@util/safe-resource';

const SHOWN = 3;

/**
 * Home «آخر النشاط» (D8, DA-3): the last rows of `GET /api/activity` - each source already filtered by the caller's
 * permissions and scope on the server, so none at all for a person whose modules have no source. A row links to the record
 * (`Link` is a web URL whose `?open=` opens it).
 */
@Component({
  selector: 'app-home-activity',
  imports: [RouterLink, AmsCard, AmsLoadError, AmsLoading],
  templateUrl: './home-activity.html',
  styleUrl: './home-activity.scss',
})
export class HomeActivity {
  private readonly api = inject(DiscoveryApiService);
  protected readonly feed = safeRxResource({ stream: () => this.api.activity(SHOWN) });

  /** `undefined` while the feed is not in, or failed. */
  protected readonly rows = computed(() =>
    this.feed.value()?.map((a, i) => {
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