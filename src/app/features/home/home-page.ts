import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { longDateCairo } from '@core/date/date';
import { allowedCreateTypes } from '@core/nav/create-type-rules';
import { IA_GROUPS, pageAllowed, pageLink } from '@core/nav/ia';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { waitingPlaces, waitingTotal, waitingWork } from '@core/nav/waiting-work';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsIcon } from '@ui/icon/icon';
import { countAr } from '@util/date';
import { mediaSignal, PHONE_QUERY } from '@util/media';

import { HomeActivity } from './activity/home-activity';
import { HomeCreate } from './create/home-create';
import { HomeDrafts } from './drafts/home-drafts';
import { HomeModuleCard } from './modules/module-card';

/** The order of the cards, as approved (`prototype/outside-pages`). */
const CARD_ORDER: readonly string[] = ['kit', 'bensup', 'fin', 'inv', 'hr'];

/**
 * D2 (design v2, artboard Main; N2, D-9, D-10): «الرئيسية», where every role lands.
 * - The greeting: the token's own name, today's Cairo date and how much work waits, the same total as the bell.
 * - «ماذا تريد أن تضيف؟» (`create/home-create`): only the types the person may create; with none, their own pages.
 * - «أكمل ما بدأته» (`drafts/home-drafts`): the person's own drafts, under the buttons.
 * - A card for each module the person may open (`modules/module-card`), its work from `core/nav/waiting-work.ts`.
 *   On a phone, only the modules with work waiting (or with a count that failed).
 * - «آخر النشاط» (`activity/home-activity`), not on a phone.
 */
@Component({
  selector: 'app-home-page',
  imports: [RouterLink, AmsIcon, HomeActivity, HomeCreate, HomeDrafts, HomeModuleCard],
  templateUrl: './home-page.html',
  styleUrl: './home-page.scss',
  host: { class: 'home' },
})
export class HomePage {
  private readonly permissions = inject(PermissionService);
  private readonly badges = inject(NavBadgeService);

  protected readonly today = longDateCairo(true);
  protected readonly name = computed(() => this.permissions.displayName() || 'بك');
  private readonly has = (p: string) => this.permissions.has(p);

  protected readonly phone = mediaSignal(PHONE_QUERY);

  private readonly places = computed(() => waitingPlaces(this.has));
  private readonly work = computed(() => waitingWork(this.has, (key) => this.badges.count(key)));

  protected readonly modules = computed(() =>
    IA_GROUPS.filter((g) => g.id !== null && g.pages.some((p) => pageAllowed(p, this.has)))
      .sort((a, b) => CARD_ORDER.indexOf(a.id!) - CARD_ORDER.indexOf(b.id!))
      .map((group) => ({ group, work: this.work().filter((w) => w.group.id === group.id) }))
      .filter(({ group, work }) => !this.phone() || work.length > 0 || this.places().some((p) => p.group.id === group.id && this.badges.failed(p.key))),
  );

  /** The greeting's line; `null` while a count is not in, or its read failed (what waits is not known then). */
  protected readonly waiting = computed(() => {
    if (this.places().some((p) => this.badges.pending(p.key))) return null;
    const n = waitingTotal(this.work());
    return n ? countAr(n, 'أمر واحد ينتظر إجراءً منك', 'أمران ينتظران إجراءً منك', 'أمور تنتظر إجراءً منك', 'أمرًا ينتظر إجراءً منك') : 'لا شيء مطلوب منك الآن';
  });

  protected readonly createTypes = computed(() => allowedCreateTypes(this.has));

  /** A role with no create action keeps a way into its own pages (N2). */
  protected readonly pages = computed(() =>
    IA_GROUPS.flatMap((g) => g.pages)
      .filter((p) => pageAllowed(p, this.has))
      .map((p) => ({ id: p.id, label: p.title ?? p.label, icon: p.icon, link: pageLink(p, this.has) })),
  );
}