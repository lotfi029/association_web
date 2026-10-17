import { InteractivityChecker } from '@angular/cdk/a11y';
import { Component, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AmsConfirmDialog } from './confirm-dialog';

@Component({
  imports: [AmsConfirmDialog],
  template: `<button type="button" id="opener">حذف</button>
    <ams-confirm-dialog title="حذف المرفق" description="لا يمكن التراجع." confirmLabel="حذف" />`,
})
class Host {
  readonly dialog = viewChild.required(AmsConfirmDialog);
}

async function setup() {
  const fixture = TestBed.createComponent(Host);
  document.body.append(fixture.nativeElement);
  fixture.detectChanges();
  const opener = document.getElementById('opener') as HTMLButtonElement;
  opener.focus();
  const result = fixture.componentInstance.dialog().request();
  fixture.detectChanges();
  await fixture.whenStable();
  await new Promise((r) => setTimeout(r, 0));
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const buttons = () => [...(dialog()?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
  return { fixture, opener, result, dialog, buttons };
}

const settle = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
  fixture.detectChanges();
  await fixture.whenStable();
  await new Promise((r) => setTimeout(r, 0));
};

/** BS-W3 (W-R5): the confirm dialog — modal, named and described, focus trapped, Escape = «رجوع», focus returned. */
describe('ams-confirm-dialog (BS-W3)', () => {
  // jsdom has no layout, so the CDK's visibility test rejects every element; this checker keeps its real rules otherwise.
  beforeEach(() => {
    const focusable = (el: HTMLElement) => !(el as HTMLButtonElement).disabled && (el.tabIndex >= 0 || el instanceof HTMLButtonElement);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: InteractivityChecker,
          useValue: { isFocusable: focusable, isTabbable: focusable, isVisible: () => true, isDisabled: (el: HTMLElement) => !!(el as HTMLButtonElement).disabled },
        },
      ],
    });
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('is a modal dialog named by its title and described by its text', async () => {
    const { dialog } = await setup();
    const d = dialog()!;
    expect(d.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(d.getAttribute('aria-labelledby')!)?.textContent).toBe('حذف المرفق');
    expect(document.getElementById(d.getAttribute('aria-describedby')!)?.textContent).toBe('لا يمكن التراجع.');
  });

  it('captures focus inside, on the safe «رجوع» first, and traps Tab within', async () => {
    const { dialog, buttons } = await setup();
    expect(dialog()!.contains(document.activeElement)).toBe(true);
    expect((document.activeElement as HTMLElement).textContent?.trim()).toBe('رجوع');
    expect(buttons().map((b) => b.textContent?.trim())).toEqual(['رجوع', 'حذف']);
    // CdkTrapFocus adds its two focus anchors around the content.
    expect(dialog()!.querySelectorAll('.cdk-focus-trap-anchor').length + document.querySelectorAll('.cdk-focus-trap-anchor').length).toBeGreaterThanOrEqual(2);
  });

  it('Escape resolves false, closes, and gives focus back to the opener', async () => {
    const { fixture, opener, result, dialog } = await setup();
    dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle(fixture);
    expect(await result).toBe(false);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('confirm resolves true', async () => {
    const { fixture, result, buttons } = await setup();
    buttons()[1].click();
    await settle(fixture);
    expect(await result).toBe(true);
  });

  it('«رجوع» resolves false', async () => {
    const { fixture, result, buttons } = await setup();
    buttons()[0].click();
    await settle(fixture);
    expect(await result).toBe(false);
  });
});
