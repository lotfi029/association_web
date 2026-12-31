import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { longDateCairo } from '@core/date/date';
import { allowedCreateTypes } from '@core/nav/create-type-rules';
import { IA_GROUPS, pageAllowed, pageLink } from '@core/nav/ia';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { waitingTotal, waitingUnknown, waitingWork } from '@core/nav/waiting-work';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { countAr } from '@util/date';
import { mediaSignal, PHONE_QUERY } from '@util/media';

import { HomeActivity } from './activity/home-activity';
import { HomeCreate } from './create/home-create';
import { HomeDrafts } from './drafts/home-drafts';
import { HomeModuleCard } from './modules/module-card';

/** The order of the cards, as approved (`prototype/outside-pages`). */
const CARD_ORDER: readonly string[] = ['kit', 'bensup', 'fin', 'inv', 'hr'];

/** The most rows a card shows: three of the activity, two of a module's work. */
const ROWS = 3;

/**
 * D2 (design v2, artboard Main; N2, D-9, D-10): «الرئيسية», where every role lands.
 * - The greeting: the token's own name, today's Cairo date and how much work waits, the same total as the menu.
 * - «ماذا تريد أن تضيف؟» (`create/home-create`): only the types the person may create; with none, their own pages.
 * - «أكمل ما بدأته» (`drafts/home-drafts`): the person's own drafts, under the buttons.
 * - A card for each module the person may open (`modules/module-card`), its work from `core/nav/waiting-work.ts`.
 *   On a phone, only the modules with work waiting (or with a count that failed).
 * - «آخر النشاط» (`activity/home-activity`), not on a phone.
 *
 * On a page frame: a window without the room for every card shows fewer rows in each, down to one, and only then do the cards scroll.
 */
@Component({
  selector: 'app-home-page',
  imports: [NgTemplateOutlet, RouterLink, AmsIcon, AmsPageFrame, HomeActivity, HomeCreate, HomeDrafts, HomeModuleCard],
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

  protected readonly mostRows = ROWS;
  /** «عرض الكل» was pressed: every row, and the content scrolls. */
  protected readonly whole = signal(false);
  private readonly frame = viewChild(AmsPageFrame);
  protected readonly create = viewChild(HomeCreate);
  /** The rows of a card that the window has room for; `null` = all of them. */
  protected readonly shownRows = computed(() => this.frame()?.shownRows() ?? null);

  private readonly unknown = computed(() => waitingUnknown(this.has, this.badges));
  private readonly work = computed(() => waitingWork(this.has, (key) => this.badges.count(key)));

  protected readonly modules = computed(() =>
    IA_GROUPS.filter((g) => g.id !== null && g.pages.some((p) => pageAllowed(p, this.has)))
      .sort((a, b) => CARD_ORDER.indexOf(a.id!) - CARD_ORDER.indexOf(b.id!))
      .map((group) => ({ group, work: this.work().filter((w) => w.group.id === group.id) }))
      .filter(({ group, work }) => !this.phone() || work.length > 0 || this.unknown().failed.some((p) => p.group.id === group.id)),
  );

  /** The greeting's line; `null` while a count is not in, or its read failed (what waits is not known then). */
  protected readonly waiting = computed(() => {
    if (this.unknown().loading || this.unknown().failed.length) return null;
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