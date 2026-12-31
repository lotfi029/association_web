import { SearchDialog } from '@layout/search/search-dialog';
import { Component, computed, ElementRef, inject, input, output } from '@angular/core';
import { IaScope } from '@core/nav/ia';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';

const MAX_ON_BELL = 99;

/**
 * The top bar: one search, the scope selector of the current tab (warehouse / fund, from `ScopeStore` / `FundScopeStore`)
 * and the bell «الإشعارات» (association_docs#293), whose number is the unread and which opens their window. Without `notifications` there is no
 * bell: the work that waits is counted in the menu and on «الرئيسية». The day's date is on the pages that need it, not
 * here. Up to 900px a menu button opens the sidebar drawer. Styles: `styles/_shell.scss`.
 */
@Component({
  selector: 'app-topbar',
  imports: [AmsButton, AmsIcon, SearchDialog],
  templateUrl: './app-topbar.html',
  host: { class: 'app-topbar' },
})
export class AppTopbar {
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly fundScope = inject(FundScopeStore);
  private readonly host = inject(ElementRef<HTMLElement>);

  readonly scope = input<IaScope>(null);
  readonly menuToggled = output<void>();
  /** This many unread (null: not known yet); null for a person without the notification center. */
  readonly notifications = input<{ readonly unread: number | null } | null>(null);
  readonly notificationsOpened = output<void>();

  protected readonly notificationsLabel = computed(() => {
    const unread = this.notifications()?.unread;
    return unread ? `الإشعارات، ${unread} غير مقروء` : 'الإشعارات';
  });
  protected readonly notificationsMark = computed(() => {
    const unread = this.notifications()?.unread ?? 0;
    return unread > MAX_ON_BELL ? `${MAX_ON_BELL}+` : `${unread || ''}`;
  });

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
