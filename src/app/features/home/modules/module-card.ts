import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { number } from '@core/format/format';
import { type IaGroup, pageAllowed, pageLink } from '@core/nav/ia';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { waitingLink, waitingPlaces, type WaitingWork } from '@core/nav/waiting-work';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsCard } from '@ui/card/card';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { mediaSignal, PHONE_QUERY } from '@util/media';
import { safeRxResource } from '@util/safe-resource';
import { cardWork } from './card-work';
import { ModuleFigures } from './module-figures';

/** One module on «الرئيسية»: the work that waits there, two kinds at most, then two figures (not on a phone). */
@Component({
  selector: 'app-home-module-card',
  imports: [RouterLink, AmsCard, AmsIcon, AmsLoadError, AmsLoading],
  templateUrl: './module-card.html',
  styleUrl: './module-card.scss',
})
export class HomeModuleCard {
  private readonly permissions = inject(PermissionService);
  private readonly badges = inject(NavBadgeService);
  private readonly moduleFigures = inject(ModuleFigures);
  private readonly has = (p: string) => this.permissions.has(p);

  /** A module the person may open. */
  readonly group = input.required<IaGroup>();
  /** The rows of `waitingWork` in this module. */
  readonly work = input.required<readonly WaitingWork[]>();
  /** The rows the window has room for (`ams-page-frame`, which hides the others): «الكل» counts from there. */
  readonly rows = input<number | null>(null);

  protected readonly shown = computed(() => cardWork(this.work(), this.rows()));
  /** The module's own home, or the first of its pages the person may open. */
  protected readonly home = computed(() => pageLink(this.group().pages.find((p) => pageAllowed(p, this.has)) ?? this.group().pages[0], this.has));

  /** The counts this card shows. */
  private readonly keys = computed(() =>
    waitingPlaces(this.has)
      .filter((p) => p.group.id === this.group().id)
      .map((p) => p.key),
  );
  protected readonly awaited = computed(() => this.keys().some((key) => this.badges.pending(key)));

  protected readonly phone = mediaSignal(PHONE_QUERY);
  /** One read for the card, made once: it follows neither the counts nor the other cards. */
  private readonly read = safeRxResource({
    params: () => (this.phone() ? undefined : (this.group().id ?? undefined)),
    stream: ({ params: id }) => this.moduleFigures.read(id),
  });
  protected readonly figures = computed(() =>
    this.moduleFigures.of(this.group().id ?? '').map(({ label, badge }, i) => ({ label, value: badge ? this.badges.count(badge) : (this.read.value()?.[i] ?? null) })),
  );

  private readonly failedKeys = computed(() => this.keys().filter((key) => this.badges.failed(key)));
  protected readonly failed = computed(() => this.failedKeys().length > 0 || !!this.read.error());

  protected readonly number = number;
  protected readonly link = waitingLink;

  /** Asks again for what failed in this card, and nothing else. */
  protected retry(): void {
    this.badges.invalidateMany(this.failedKeys());
    if (this.read.error()) this.read.reload();
  }
}