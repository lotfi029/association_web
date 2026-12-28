import { Component, computed, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatInstantCairo } from '@core/date/date';
import { DiscoveryApiService } from '@data/reference/discovery-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { safeRxResource } from '@util/safe-resource';

const SHOWN = 3;

/**
 * Home «آخر النشاط» (D8, DA-3): the last rows of `GET /api/activity` - each source already filtered by the caller's
 * permissions and scope on the server, so none at all for a person whose modules have no source. A row links to the record
 * (`Link` is a web URL whose `?open=` opens it). A window without the room hides the last ones, and «عرض الكل» shows them.
 */
@Component({
  selector: 'app-home-activity',
  imports: [RouterLink, AmsButton, AmsCard, AmsLoadError, AmsLoading],
  templateUrl: './home-activity.html',
  styleUrl: './home-activity.scss',
})
export class HomeActivity {
  private readonly api = inject(DiscoveryApiService);
  protected readonly feed = safeRxResource({ stream: () => this.api.activity(SHOWN) });

  /** The rows the window has room for (`ams-page-frame`, which hides the others); `null` = all. */
  readonly rows = input<number | null>(null);
  readonly allAsked = output<void>();
  private readonly entriesList = viewChild<ElementRef<HTMLElement>>('entriesList');
  protected readonly hidden = computed(() => (this.entries()?.length ?? 0) > (this.rows() ?? SHOWN));
  protected showAll(): void {
    this.allAsked.emit();
    this.entriesList()?.nativeElement.focus(); // the pressed button goes away
  }

  /** `undefined` while the feed is not in, or failed. */
  protected readonly entries = computed(() =>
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