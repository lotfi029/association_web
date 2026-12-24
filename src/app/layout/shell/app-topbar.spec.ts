import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { AppTopbar } from './app-topbar';

describe('app-topbar', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('holds one search and the bell, and the bell says whether its list is open', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(AppTopbar);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const names = [...el.querySelectorAll<HTMLButtonElement>('header button')].map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['القائمة', 'ابحث عن موظف أو أسرة أو مستند', 'التنبيهات']);
    expect(el.querySelector('.tb__date')).toBeNull();

    const bell = el.querySelector<HTMLButtonElement>('button[aria-label="التنبيهات"]')!;
    const list = el.querySelector<HTMLElement>('[role="dialog"]')!;
    expect([bell.getAttribute('aria-haspopup'), bell.getAttribute('aria-expanded'), list.hidden]).toEqual(['dialog', 'false', true]);
    bell.click();
    fixture.detectChanges();
    expect([bell.getAttribute('aria-expanded'), list.hidden]).toEqual(['true', false]);
  });
});
