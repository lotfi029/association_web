import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppTopbar, BellItem } from './app-topbar';

const LINES: readonly BellItem[] = [
  { key: 'fRev', label: 'حركات تلقائية تحتاج مراجعة', count: 4, path: '/finance/transactions', query: null },
  { key: 'lnLate', label: 'مستفيدون متأخرون في القرض الحسن', count: 2, path: '/finance/loans', query: null },
];

function setup(lines: readonly BellItem[] = []) {
  const fixture = TestBed.createComponent(AppTopbar);
  fixture.componentRef.setInput('bell', lines);
  document.body.append(fixture.nativeElement);
  const el: HTMLElement = fixture.nativeElement;
  const render = () => {
    fixture.detectChanges();
    TestBed.tick();
  };
  render();
  const bell = el.querySelector<HTMLButtonElement>('[data-testid="bell"] button')!;
  const list = el.querySelector<HTMLElement>('.tb__pop')!;
  const open = () => {
    bell.click();
    render();
    expect(list.hidden).toBe(false);
  };
  return { el, render, bell, list, open };
}

describe('app-topbar', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] }));
  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('holds one search and the bell, and the bell says whether its list is open', () => {
    const { el, bell, list, open } = setup();
    const names = [...el.querySelectorAll<HTMLButtonElement>('header button')].map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['القائمة', 'ابحث عن موظف أو أسرة أو مستند', 'التنبيهات']);
    expect(el.querySelector('.tb__date')).toBeNull();
    expect([bell.getAttribute('aria-haspopup'), bell.getAttribute('aria-expanded'), list.hidden]).toEqual(['dialog', 'false', true]);
    open();
    expect(bell.getAttribute('aria-expanded')).toBe('true');
  });

  it('the bell says the sum of its lines', () => {
    const { bell } = setup(LINES);
    expect(bell.getAttribute('aria-label')).toBe('التنبيهات — 6 بحاجة إلى إجراء');
  });

  it('Escape closes the list and gives focus back to the bell', () => {
    const { render, bell, list, open } = setup(LINES);
    open();
    list.querySelector('a')!.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    render();
    expect(list.hidden).toBe(true);
    expect(document.activeElement).toBe(bell);
  });

  it('a click outside does the same', () => {
    const { render, bell, list, open } = setup(LINES);
    open();
    list.querySelector('a')!.focus();
    (document.activeElement as HTMLElement).blur();
    document.body.click();
    render();
    expect(list.hidden).toBe(true);
    expect(document.activeElement).toBe(bell);
  });

  it('a click on a field of the page closes the list and leaves the focus in the field', () => {
    const { render, list, open } = setup(LINES);
    const field = document.createElement('input');
    document.body.append(field);
    open();
    field.focus();
    field.click();
    render();
    expect(list.hidden).toBe(true);
    expect(document.activeElement).toBe(field);
  });
});