import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { ActiveSeasonStore } from '@data/reference/active-season.store';
import { KitchenWriteGate } from './kitchen-write-gate';

/**
 * W6 (SE-W W1, prototype v3.5 `seasonBanner`): on the kitchen's document pages, the header kitchen's season state —
 * inactive kitchen (danger), «لا يوجد موسم نشط — أنشئ موسمًا أو فعّله» (warning), or, with `showAlways`, the active
 * season and its period (info). The pages hide their create buttons through `KitchenWriteGate`.
 */
@Component({
  selector: 'app-season-banner',
  imports: [RouterLink],
  template: `
    @if (gate.kitchenInactive()) {
      <p class="banner banner--danger" data-testid="season-banner">
        المطبخ غير نشط — أُغلق موسمه. لا تُنشأ مستندات جديدة حتى يُفعَّل موسم جديد. <a routerLink="/kitchen/seasons">مواسم المطبخ</a>
      </p>
    } @else if (gate.noActiveSeason()) {
      <p class="banner banner--warn" data-testid="season-banner">
        لا يوجد موسم نشط — أنشئ موسمًا أو فعّله. <a routerLink="/kitchen/seasons">مواسم المطبخ</a>
      </p>
    } @else if (showAlways() && seasons.selected(); as s) {
      <p class="banner" data-testid="season-banner">
        الموسم النشط: <b>{{ s.nameAr }}</b> (حتى {{ formatDateOnly(s.endDate) }}). كل مستند جديد يُختم بالموسم؛ إغلاقه يعطّل المطبخ ومخزنه.
      </p>
    }
  `,
  styles: `
    .banner {
      margin: 0 0 var(--s4);
      padding: var(--s3) var(--s4);
      border-radius: var(--r-input);
      background: var(--info-bg, var(--subsurface));
      color: var(--info, var(--text-2));
      font-size: 13px;
      line-height: 1.7;
    }
    .banner--warn {
      background: var(--warning-bg, var(--subsurface));
      color: var(--warning, var(--text-1));
    }
    .banner--danger {
      background: var(--danger-bg, var(--subsurface));
      color: var(--danger);
    }
    a {
      color: inherit;
      font-weight: 600;
    }
  `,
})
export class SeasonBanner {
  protected readonly gate = inject(KitchenWriteGate);
  protected readonly seasons = inject(ActiveSeasonStore);
  protected readonly formatDateOnly = formatDateOnly;
  readonly showAlways = input(false);
}
