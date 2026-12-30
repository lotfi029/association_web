import { SearchDialog } from '@layout/search/search-dialog';
import { focusIsElsewhere } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { Component, computed, ElementRef, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IaScope } from '@core/nav/ia';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';

export interface BellItem {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly path: string;
  readonly query: Record<string, string> | null;
}

const MAX_ON_BELL = 99;

/**
 * The top bar: one search, the scope selector of the current tab (warehouse / fund, from `ScopeStore` / `FundScopeStore`)
 * and the bell (D-3): a line for each kind of work that waits for this user, each a link; its number is
 * their sum. It says that nothing waits only when every count is in. Who has `notifications` has the bell «الإشعارات»
 * in its place (association_docs#293): the number of the unread, and a press opens their window. The day's date is on the pages that need it, not
 * here. Up to 900px a menu button opens the sidebar drawer. Styles: `styles/_shell.scss`.
 */
@Component({
  selector: 'app-topbar',
  imports: [RouterLink, AmsButton, AmsIcon, AmsLoadError, AmsLoading, SearchDialog],
  templateUrl: './app-topbar.html',
  host: { class: 'app-topbar', '(document:click)': 'onDocumentClick($event)', '(document:keydown.escape)': 'onEscape()' },
})
export class AppTopbar {
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly fundScope = inject(FundScopeStore);
  private readonly host = inject(ElementRef<HTMLElement>);

  readonly scope = input<IaScope>(null);
  readonly bell = input<readonly BellItem[]>([]);
  /** A count of the bell is still loading. */
  readonly bellLoading = input(false);
  /** A count of the bell could not be read; `bellRetried` asks for it again. */
  readonly bellFailed = input(false);
  readonly bellRetried = output<void>();
  readonly menuToggled = output<void>();
  /** The bell is «الإشعارات», with this many unread (null: not known yet); null when the person has the bell of the counts. */
  readonly notifications = input<{ readonly unread: number | null } | null>(null);
  readonly notificationsOpened = output<void>();

  protected readonly bellOpen = signal(false);
  /** WEB-7 (C-3): the bell's list is an overlay too — Escape closes it only when it is on top. */
  private readonly overlay = useOverlay(() => this.bellOpen(), 'bell');

  protected onEscape(): void {
    if (this.bellOpen() && this.overlay.isTop()) this.closeBell();
  }

  /** Closes the list and gives focus back to the bell. */
  private closeBell(): void {
    this.bellOpen.set(false);
    this.host.nativeElement.querySelector('[data-testid="bell"] button')?.focus();
  }

  protected readonly bellTotal = computed(() => this.bell().reduce((a, b) => a + b.count, 0));
  protected readonly bellLabel = computed(() => {
    const parts = [this.bellTotal() ? `${this.bellTotal()} بحاجة إلى إجراء` : '', this.bellFailed() ? 'تعذّر تحميل بعض الأرقام' : ''].filter(Boolean);
    return ['التنبيهات', parts.join('، و')].filter(Boolean).join(' — ');
  });

  protected readonly notificationsLabel = computed(() => {
    const unread = this.notifications()?.unread;
    return unread ? `الإشعارات، ${unread} غير مقروء` : 'الإشعارات';
  });
  protected readonly notificationsMark = computed(() => {
    const unread = this.notifications()?.unread ?? 0;
    return unread > MAX_ON_BELL ? `${MAX_ON_BELL}+` : `${unread || ''}`;
  });

  protected onDocumentClick(event: Event): void {
    const wrap: HTMLElement | null = this.host.nativeElement.querySelector('.tb__bellwrap');
    if (!this.bellOpen() || wrap?.contains(event.target as Node)) return;
    if (focusIsElsewhere(wrap)) this.bellOpen.set(false);
    else this.closeBell();
  }

  /** Gives focus back to the button that opened the phone menu. */
  focusMenuButton(): void {
    this.host.nativeElement.querySelector('.tb__menu button')?.focus();
  }

  protected onWarehouse(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.scopeStore.selectWarehouse(value === 'all' ? null : value);
  }

  protected onFund(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.fundScope.select(value === 'all' ? null : value);
  }
}
