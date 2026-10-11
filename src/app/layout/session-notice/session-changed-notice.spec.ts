import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOKENS_STORAGE_KEY } from '@core/auth/token-store';
import { PAGE_RELOAD, SessionChangedNotice } from './session-changed-notice';

const pair = (refresh: string) => ({
  accessToken: 'h.e30.s',
  accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
  refreshToken: refresh,
  refreshTokenExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  mustChangePassword: false,
});
const settle = () => new Promise((r) => setTimeout(r, 50));

/** CW-4 / C-2: another tab's sign-out shows the blocking notice; «حسنًا» is the reload. */
describe('SessionChangedNotice (CW-4)', () => {
  const reload = vi.fn();
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(TOKENS_STORAGE_KEY, JSON.stringify(pair('ref-A')));
    reload.mockReset();
    TestBed.configureTestingModule({ providers: [{ provide: PAGE_RELOAD, useValue: reload }] });
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('hidden until another tab signs out; then a focused alertdialog whose button reloads', async () => {
    const fixture = TestBed.createComponent(SessionChangedNotice);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();

    localStorage.removeItem(TOKENS_STORAGE_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: TOKENS_STORAGE_KEY }));
    TestBed.tick();
    await fixture.whenStable();
    await settle();
    TestBed.tick();

    const dialog = document.querySelector('[role="alertdialog"]');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(dialog!.getAttribute('aria-describedby')!)?.textContent).toContain(
      'تم تسجيل الخروج أو تغيير المستخدم من نافذة أخرى — سيتم تحديث الصفحة',
    );
    const button = dialog!.querySelector('button')!;
    expect(button.textContent?.trim()).toBe('حسنًا');
    expect(document.activeElement).toBe(button);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull(); // blocking
    button.click();
    expect(reload).toHaveBeenCalledTimes(1);
    fixture.nativeElement.remove();
  });
});
