import { SearchDialog } from '@layout/search/search-dialog';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { Component, computed, ElementRef, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IaScope } from '@core/nav/ia';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';

export interface BellItem {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly path: string;
  readonly query: Record<string, string> | null;
}

/**
 * The top bar: one search, the scope selector of the current tab (warehouse / fund, from `ScopeStore` / `FundScopeStore`)
 * and the bell (D-3): the non-zero nav-badge counts this user can see, each a link. The day's date is on the pages that
 * need it, not here. Up to 900px a menu button opens the sidebar drawer. Styles: `styles/_shell.scss`.
 */
@Component({
  selector: 'app-topbar',
  imports: [RouterLink, AmsButton, AmsIcon, SearchDialog],
  templateUrl: './app-topbar.html',
  host: { class: 'app-topbar', '(document:click)': 'onDocumentClick($event)', '(document:keydown.escape)': 'onEscape()' },
})
export class AppTopbar {
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly fundScope = inject(FundScopeStore);
  private readonly host = inject(ElementRef<HTMLElement>);

  readonly scope = input<IaScope>(null);
  readonly bell = input<readonly BellItem[]>([]);
  readonly menuToggled = output<void>();

  protected readonly bellOpen = signal(false);
  /** WEB-7 (C-3): the bell's list is an overlay too — Escape closes it only when it is on top. */
  private readonly overlay = useOverlay(() => this.bellOpen(), 'bell');

  protected onEscape(): void {
    if (this.bellOpen() && this.overlay.isTop()) this.bellOpen.set(false);
  }
  protected readonly bellTotal = computed(() => this.bell().reduce((a, b) => a + b.count, 0));
  protected readonly bellLabel = computed(() => (this.bellTotal() ? `التنبيهات — ${this.bellTotal()} بحاجة إلى إجراء` : 'التنبيهات'));

  protected onDocumentClick(event: Event): void {
    if (this.bellOpen() && !this.host.nativeElement.querySelector('.tb__bellwrap')?.contains(event.target as Node)) this.bellOpen.set(false);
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
