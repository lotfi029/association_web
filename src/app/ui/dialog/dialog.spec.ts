import { InteractivityChecker } from '@angular/cdk/a11y';
import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { AmsDialog } from './dialog';

@Component({
  imports: [AmsDialog],
  template: `<button type="button" id="opener" (click)="open.set(true)">فتح</button>
    <ams-dialog [(open)]="open" title="تغيير الحالة" subtitle="أسرة محمد أحمد" [danger]="danger()" [dirty]="dirty()" [saveDisabled]="notReady()" (saved)="saves = saves + 1" (closed)="closes = closes + 1">
      <input id="reason" aria-label="السبب" />
      @if (extra()) {
        <button amsDialogFooter type="button">مسح التصفية</button>
      }
    </ams-dialog>`,
})
class Host {
  readonly open = signal(false);
  readonly danger = signal(false);
  readonly dirty = signal(false);
  readonly extra = signal(false);
  readonly notReady = signal(false);
  saves = 0;
  closes = 0;
  readonly dialog = viewChild.required(AmsDialog);
}

const settle = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
  fixture.detectChanges();
  await fixture.whenStable();
  await new Promise((r) => setTimeout(r, 0));
  fixture.detectChanges();
};

/** RD2 (A6 / M1): the centred dialog - modal, named, Escape when on top, first focus, «تجاهل التغييرات؟», danger focus. */
describe('ams-dialog (RD2 M1)', () => {
  beforeEach(() => {
    const focusable = (el: HTMLElement) => !(el as HTMLButtonElement).disabled && (el.tabIndex >= 0 || el instanceof HTMLButtonElement || el instanceof HTMLInputElement);
    TestBed.configureTestingModule({
      providers: [{ provide: InteractivityChecker, useValue: { isFocusable: focusable, isTabbable: focusable, isVisible: () => true, isDisabled: () => false } }],
    });
  });
  afterEach(() => document.body.querySelectorAll('[role="dialog"]').forEach((e) => e.remove()));

  async function setup() {
    const fixture = TestBed.createComponent(Host);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    (document.getElementById('opener') as HTMLButtonElement).click();
    await settle(fixture);
    return { fixture, host: fixture.componentInstance, dialog: () => document.querySelector<HTMLElement>('[role="dialog"]') };
  }

  it('is a named modal with the title, the subtitle and «حفظ» first, «إلغاء» second', async () => {
    const { dialog } = await setup();
    const d = dialog()!;
    expect(d.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(d.getAttribute('aria-labelledby')!)?.textContent).toContain('تغيير الحالة');
    expect(d.textContent).toContain('أسرة محمد أحمد');
    const foot = [...d.querySelectorAll('.ams-dialog__foot button')].map((b) => b.textContent?.trim());
    expect(foot).toEqual(['حفظ', 'إلغاء']);
  });

  it('keeps «إلغاء» last after what the caller adds; a dangerous button stands beside it, not in the first place', async () => {
    const { fixture, host, dialog } = await setup();
    const foot = () => [...dialog()!.querySelectorAll('.ams-dialog__foot button')].map((b) => b.textContent?.trim());
    host.extra.set(true);
    await settle(fixture);
    expect(foot()).toEqual(['حفظ', 'مسح التصفية', 'إلغاء']);
    host.danger.set(true);
    await settle(fixture);
    expect(foot()).toEqual(['مسح التصفية', 'حذف نهائي', 'إلغاء']);
  });

  it('keeps save off, and saves nothing, while the caller says it is not ready', async () => {
    const { fixture, host, dialog } = await setup();
    const save = () => dialog()!.querySelector<HTMLButtonElement>('.ams-dialog__primary button')!;
    host.notReady.set(true);
    await settle(fixture);
    expect(save().disabled).toBe(true);
    save().click();
    expect(host.saves).toBe(0);
    host.notReady.set(false);
    await settle(fixture);
    expect(save().disabled).toBe(false);
    save().click();
    expect(host.saves).toBe(1);
  });

  it('focuses the first field on open', async () => {
    await setup();
    expect(document.activeElement?.id).toBe('reason');
  });

  it('emits saved on «حفظ» and stays open (the caller closes after a good save)', async () => {
    const { fixture, host, dialog } = await setup();
    (dialog()!.querySelector('.ams-dialog__primary button') as HTMLButtonElement).click();
    await settle(fixture);
    expect(host.saves).toBe(1);
    expect(dialog()).not.toBeNull();
  });

  it('Escape closes it and emits closed', async () => {
    const { fixture, host, dialog } = await setup();
    dialog()!.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle(fixture);
    expect(dialog()).toBeNull();
    expect(host.closes).toBe(1);
  });

  it('with unsaved edits a close asks «تجاهل التغييرات؟» first', async () => {
    const { fixture, host, dialog } = await setup();
    host.dirty.set(true);
    await settle(fixture);
    (dialog()!.querySelector('.ams-dialog__close') as HTMLButtonElement).click();
    await settle(fixture);
    expect(dialog()!.textContent).toContain('تجاهل التغييرات؟');
    (dialog()!.querySelector('[data-testid="dialog-discard"] button') as HTMLButtonElement).click();
    await settle(fixture);
    expect(dialog()).toBeNull();
  });

  it('a danger dialog says «حذف نهائي» and focuses «إلغاء» first', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.danger.set(true);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    fixture.componentInstance.open.set(true);
    await settle(fixture);
    const d = document.querySelector('[role="dialog"]')!;
    expect(d.querySelector('.ams-dialog__primary')?.textContent?.trim()).toBe('حذف نهائي');
    expect(document.activeElement?.textContent?.trim()).toBe('إلغاء');
  });
});

@Component({
  imports: [AmsDialog],
  template: `<ams-dialog [open]="true" title="تصفية" saveLabel="تطبيق" [fullOnPhone]="full()"><input aria-label="الحالة" /></ams-dialog>`,
})
class SideHost {
  readonly full = signal(false);
}

describe('ams-dialog as the side window, on a phone', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('innerWidth', 390);
    TestBed.configureTestingModule({ providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }] });
  });
  afterEach(() => vi.unstubAllGlobals());

  function open(full: boolean) {
    const fixture = TestBed.createComponent(SideHost);
    fixture.componentInstance.full.set(full);
    fixture.detectChanges();
    const panel = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[role="dialog"]')!;
    return { panel, height: panel.style.getPropertyValue('--win-h'), grip: panel.querySelector('[role="separator"][aria-label="تغيير ارتفاع النافذة"]') };
  }

  it('fills the screen when the caller asks for it, with the main button in its foot', () => {
    const { panel, height, grip } = open(true);
    expect(height).toBe('100dvh');
    expect(grip).toBeNull();
    expect(panel.querySelector('.ams-drawer__foot button')?.textContent?.trim()).toBe('تطبيق');
  });

  it('is the three-quarter sheet otherwise', () => {
    const { height, grip } = open(false);
    expect(height).toBe('75dvh');
    expect(grip).not.toBeNull();
  });
});
