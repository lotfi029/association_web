import { SearchDialog } from '@layout/search/search-dialog';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { Component, computed, ElementRef, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IaScope } from '@core/nav/ia';
import { ActiveSeasonStore } from '@data/reference/active-season.store';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsIcon } from '@ui/icon/icon';

export interface BellItem {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly path: string;
  readonly query: Record<string, string> | null;
}

/**
 * D1 (design v2): the 64px topbar, ported from `design/v2/Topbar.dc.html` — (search: hidden until DA, D-2), the Cairo
 * date chip, the scope selector of the current tab (warehouse / kitchen + its active season / fund — the same
 * `ScopeStore` / `FundScopeStore` as before), and the bell (D-3): the non-zero nav-badge counts this user can see, each a
 * link. The artboard's «مساعدة» button is not shown — there is no help content to open. Below 900px a menu button
 * opens the sidebar drawer.
 */
@Component({
  selector: 'app-topbar',
  imports: [RouterLink, AmsIcon, SearchDialog],
  templateUrl: './app-topbar.html',
  host: { class: 'app-topbar', '(document:click)': 'onDocumentClick($event)', '(document:keydown.escape)': 'onEscape()' },
})
export class AppTopbar {
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly activeSeasons = inject(ActiveSeasonStore);
  private readonly host = inject(ElementRef<HTMLElement>);

  readonly date = input('');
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

  protected onWarehouse(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.scopeStore.selectWarehouse(value === 'all' ? null : value);
  }

  protected onKitchen(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.scopeStore.selectKitchen(value === 'all' ? null : value);
  }

  protected onFund(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.fundScope.select(value === 'all' ? null : value);
  }
}
