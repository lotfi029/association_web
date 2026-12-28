import { InteractivityChecker } from '@angular/cdk/a11y';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AmsQuickCreate } from './quick-create';

@Component({
  imports: [AmsQuickCreate],
  template: `<ams-quick-create placement="side" formKey="tx" [(open)]="open" title="صرف" saveLabel="حفظ كمسودة" [secondLabel]="second()" [dirty]="dirty()" [fullOnPhone]="full()" testId="qc-side" (saved)="saves = saves + 1" (second)="seconds = seconds + 1" (closed)="closes = closes + 1">
    <input id="amount" aria-label="المبلغ" />
  </ams-quick-create>`,
})
class Host {
  readonly open = signal(true);
  readonly dirty = signal(false);
  readonly second = signal<string | null>('ترحيل الآن');
  readonly full = signal(false);
  saves = 0;
  seconds = 0;
  closes = 0;
}

const settle = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
  fixture.detectChanges();
  await fixture.whenStable();
  await new Promise((r) => setTimeout(r, 0));
  fixture.detectChanges();
};
const btn = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid="${id}"] button`);
const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

/** FRD: the create form in the side window (`placement="side"`). */
describe('ams-quick-create side placement (FRD)', () => {
  beforeEach(() => {
    localStorage.clear();
    const focusable = (el: HTMLElement) => !(el as HTMLButtonElement).disabled && (el.tabIndex >= 0 || el instanceof HTMLButtonElement || el instanceof HTMLInputElement);
    TestBed.configureTestingModule({
      providers: [{ provide: InteractivityChecker, useValue: { isFocusable: focusable, isTabbable: focusable, isVisible: () => true, isDisabled: () => false } }],
    });
  });
  afterEach(() => document.body.querySelectorAll('[role="dialog"]').forEach((e) => e.remove()));

  async function setup(patch?: (h: Host) => void) {
    const fixture = TestBed.createComponent(Host);
    patch?.(fixture.componentInstance);
    document.body.append(fixture.nativeElement);
    await settle(fixture);
    return { fixture, host: fixture.componentInstance };
  }

  it('opens in the side window, not a centred dialog, with no «فتح كصفحة» and a focus trap', async () => {
    await setup();
    const win = document.querySelector('[data-testid="drawer-window"]');
    expect(win).not.toBeNull();
    expect(win!.hasAttribute('cdktrapfocus')).toBe(true);
    expect(document.querySelector('.ams-dialog')).toBeNull();
    expect(document.querySelector('[data-testid="drawer-page-link"]')).toBeNull();
    expect(win!.querySelector('#amount')).not.toBeNull();
    expect(win!.querySelector('h2')?.textContent).toBe('صرف');
  });

  it('remembers its size under <formKey>-create', async () => {
    await setup();
    const grip = document.querySelector<HTMLElement>('[data-testid="drawer-grip"]')!;
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(Object.keys(localStorage).some((k) => k === 'ams.win.tx-create')).toBe(true);
  });

  it('the second action is primary and first, save turns secondary, and «إلغاء» is last', async () => {
    const { fixture, host } = await setup();
    const foot = document.querySelector('.ams-drawer__foot')!;
    const labels = [...foot.querySelectorAll('ams-button')].map((b) => b.textContent?.trim());
    expect(labels).toEqual(['ترحيل الآن', 'حفظ كمسودة', 'المزيد من التفاصيل', 'إلغاء']);
    btn('quick-second')!.click();
    btn('dialog-save')!.click();
    await settle(fixture);
    expect([host.seconds, host.saves]).toEqual([1, 1]);
  });

  it('Escape closes a clean form; a dirty form asks «تجاهل التغييرات؟» first', async () => {
    const { fixture, host } = await setup();
    escape();
    await settle(fixture);
    expect(host.open()).toBe(false);
    expect(host.closes).toBe(1);

    host.open.set(true);
    host.dirty.set(true);
    await settle(fixture);
    escape();
    await settle(fixture);
    expect(host.open()).toBe(true);
    expect(document.querySelector('[data-testid="dialog-discard"]')).not.toBeNull();
    btn('dialog-cancel')!.click();
    await settle(fixture);
    expect(host.open()).toBe(false);
  });

  describe('on a phone', () => {
    beforeEach(() => vi.stubGlobal('innerWidth', 390));
    afterEach(() => vi.unstubAllGlobals());
    const height = () => document.querySelector<HTMLElement>('[data-testid="drawer-window"]')!.style.getPropertyValue('--win-h');
    const grip = () => document.querySelector('[role="separator"][aria-label="تغيير ارتفاع النافذة"]');

    it('fills the screen when the form asks for it, with the save button in its foot', async () => {
      await setup((h) => h.full.set(true));
      expect(height()).toBe('100dvh');
      expect(grip()).toBeNull();
      expect(document.querySelector('.ams-drawer__foot [data-testid="dialog-save"]')).not.toBeNull();
    });

    it('is the sheet that can be pulled otherwise', async () => {
      await setup();
      expect(height()).toBe('50dvh');
      expect(grip()).not.toBeNull();
    });
  });
});
