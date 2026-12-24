import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Shell } from './shell';

/** The shell on a phone, its menu opened from the top bar. */
function openPhoneMenu() {
  const fixture = TestBed.createComponent(Shell);
  document.body.append(fixture.nativeElement);
  const el: HTMLElement = fixture.nativeElement;
  const render = () => {
    fixture.detectChanges();
    TestBed.tick();
  };
  render();
  const menuButton = el.querySelector<HTMLButtonElement>('header button[aria-label="القائمة"]')!;
  const isOpen = () => el.querySelector('app-sidebar')!.classList.contains('app-sidebar--open');
  menuButton.click();
  render();
  expect(isOpen()).toBe(true);
  return { el, render, menuButton, isOpen };
}

describe('app-shell: the phone menu', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 900px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('«إغلاق» closes it and focus goes back to the top bar\'s menu button', () => {
    const { el, render, menuButton, isOpen } = openPhoneMenu();
    const close = el.querySelector<HTMLButtonElement>('app-sidebar button[aria-label="إغلاق"]')!;
    close.focus();
    close.click();
    render();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(menuButton);
  });

  it('Escape does the same, and does not take the focus when the menu is closed', () => {
    const { el, render, menuButton, isOpen } = openPhoneMenu();
    const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    el.querySelector<HTMLElement>('[data-nav-id="home"]')!.focus();
    escape();
    render();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(menuButton);
    menuButton.blur();
    escape();
    expect(document.activeElement).toBe(document.body);
  });
});
