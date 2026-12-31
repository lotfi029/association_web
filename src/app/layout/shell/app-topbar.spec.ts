import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { AppTopbar } from './app-topbar';

describe('app-topbar', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] }));
  afterEach(() => TestBed.resetTestingModule());

  /** The bar of a person with this many unread, or (null) without the notification center. */
  function bar(notifications: { readonly unread: number | null } | null) {
    const fixture = TestBed.createComponent(AppTopbar);
    fixture.componentRef.setInput('notifications', notifications);
    fixture.detectChanges();
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('header button')];
  }
  const names = (buttons: readonly HTMLButtonElement[]) => buttons.map((b) => b.getAttribute('aria-label'));

  it('holds one search and the bell, which says that it opens a window', () => {
    const buttons = bar({ unread: 3 });
    expect(names(buttons)).toEqual(['القائمة', 'ابحث عن موظف أو أسرة أو مستند', 'الإشعارات، 3 غير مقروء']);
    expect(buttons[2].getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('holds the search alone for a person without the notification center', () => {
    expect(names(bar(null))).toEqual(['القائمة', 'ابحث عن موظف أو أسرة أو مستند']);
  });

  it('the fund picker is named «الصندوق», by the words a phone hides', () => {
    const fundScope = { canRead: () => true, error: () => null, hasAll: () => true, funds: () => [], selectedFundId: () => null };
    TestBed.overrideProvider(FundScopeStore, { useValue: fundScope });
    const fixture = TestBed.createComponent(AppTopbar);
    fixture.componentRef.setInput('scope', 'fund');
    fixture.detectChanges();
    const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('#app-shell-fund-scope')!;
    expect([...select.labels].map((l) => l.querySelector('.tb__scope-name')?.textContent)).toEqual(['الصندوق']);
  });
});
