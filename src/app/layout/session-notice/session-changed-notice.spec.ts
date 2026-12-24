import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_CHANNEL, TokenStore } from '@core/auth/token-store';
import { PAGE_RELOAD } from './page-reload';
import { SessionChangedNotice } from './session-changed-notice';

const pair = () => ({
  accessToken: 'h.e30.s',
  accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
  sessionExpiresAt: new Date(Date.now() + 36_000_000).toISOString(),
  mustChangePassword: false,
});
const settle = () => new Promise((r) => setTimeout(r, 50));

/** CW-4 / C-2: another tab's sign-out shows the blocking notice; «حسنًا» is the reload. */
describe('SessionChangedNotice (CW-4)', () => {
  const reload = vi.fn();
  beforeEach(() => {
    reload.mockReset();
    TestBed.configureTestingModule({ providers: [{ provide: PAGE_RELOAD, useValue: reload }] });
    TestBed.inject(TokenStore).set(pair());
  });
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('hidden until another tab signs out; then a focused alertdialog whose button reloads', async () => {
    const fixture = TestBed.createComponent(SessionChangedNotice);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();

    const otherTab = new BroadcastChannel(AUTH_CHANNEL);
    otherTab.postMessage({ type: 'signed-out' });
    await settle();
    otherTab.close();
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
