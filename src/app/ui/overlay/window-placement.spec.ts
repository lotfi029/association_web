import { InteractivityChecker } from '@angular/cdk/a11y';
import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDrawer, AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsFormWizard, AmsWizardStep, type WizardStep } from '@ui/form-wizard/form-wizard';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AMS_WINDOW_PLACEMENT } from './window-placement';

@Component({
  imports: [AmsConfirmDialog, AmsDialog, AmsDrawer, AmsDrawerPage, AmsFormWizard, AmsQuickCreate, AmsReasonDialog, AmsWizardStep],
  template: `<button type="button" id="opener">فتح</button>
    <div amsDrawerPage>
      <ams-drawer [open]="true" title="سجل" sizeKey="record"><p>السجل</p></ams-drawer>
      <ams-dialog #dialog [(open)]="dialogOpen" title="تعديل" subtitle="أسرة محمد" size="md" testId="edit" [dirty]="dirty()" [busy]="busy()" (saved)="saves = saves + 1" (closed)="closes = closes + 1">
        <input id="name" aria-label="الاسم" />
      </ams-dialog>
      <ams-confirm-dialog title="حذف المرفق" description="لا يمكن التراجع." confirmLabel="حذف" />
      <ams-reason-dialog title="إيقاف الأسرة" description="لن تُضاف مساعدات." confirmLabel="إيقاف" />
      <ams-quick-create [(open)]="quickOpen" title="قيمة جديدة" testId="quick"><input id="value" aria-label="القيمة" /></ams-quick-create>
      <ams-form-wizard [(open)]="wizardOpen" title="أسرة جديدة" [steps]="steps" testId="wizard" [dirty]="dirty()">
        <ng-template amsWizardStep="a"><input id="head" aria-label="رب الأسرة" /></ng-template>
        <ng-template amsWizardStep="b"><input id="phone" aria-label="الهاتف" /></ng-template>
      </ams-form-wizard>
    </div>`,
})
class Host {
  readonly dialogOpen = signal(false);
  readonly quickOpen = signal(false);
  readonly wizardOpen = signal(false);
  readonly dirty = signal(false);
  readonly busy = signal(false);
  readonly steps: readonly WizardStep[] = [
    { key: 'a', title: 'رب الأسرة' },
    { key: 'b', title: 'التواصل' },
  ];
  saves = 0;
  closes = 0;
  readonly confirm = viewChild.required(AmsConfirmDialog);
  readonly reason = viewChild.required(AmsReasonDialog);
}

const q = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel);
const win = () => q('[data-testid="drawer-window"]');
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('[data-testid="drawer-window"] button')].find((b) => b.textContent?.trim() === label);
const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

/** BRD: under a route that provides `'side'`, no form, confirmation or reason is centred. */
describe('AMS_WINDOW_PLACEMENT = side', () => {
  beforeEach(() => {
    localStorage.clear();
    const focusable = (el: HTMLElement) => !(el as HTMLButtonElement).disabled && (el.tabIndex >= 0 || el instanceof HTMLButtonElement || el instanceof HTMLInputElement);
    TestBed.configureTestingModule({
      providers: [
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: InteractivityChecker, useValue: { isFocusable: focusable, isTabbable: focusable, isVisible: () => true, isDisabled: () => false } },
      ],
    });
  });
  afterEach(() => document.body.querySelectorAll('[role="dialog"]').forEach((e) => e.remove()));

  async function setup() {
    const fixture = TestBed.createComponent(Host);
    document.body.append(fixture.nativeElement);
    const settle = async () => {
      for (let i = 0; i < 2; i++) {
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise((r) => setTimeout(r, 0));
      }
      fixture.detectChanges();
    };
    await settle();
    return { host: fixture.componentInstance, settle };
  }
  const centred = () => document.querySelectorAll('.ams-dialog, .ams-confirm-dialog, .ams-reason-dialog, .ams-wizard').length;

  it('a form opens in the side window, over a detail page, on its first field; closing leaves nothing behind', async () => {
    const { host, settle } = await setup();
    expect(win()).toBeNull();
    host.dialogOpen.set(true);
    await settle();
    expect(centred()).toBe(0);
    expect(q('[data-testid="edit"]')?.contains(win())).toBe(true);
    expect(win()!.textContent).toContain('أسرة محمد');
    expect(document.activeElement?.id).toBe('name');
    q<HTMLButtonElement>('[data-testid="dialog-save"] button')!.click();
    expect(host.saves).toBe(1);
    escape();
    await settle();
    expect(host.dialogOpen()).toBe(false);
    expect(host.closes).toBe(1);
    expect(q('[data-testid="edit"]')).toBeNull();
  });

  it('unsaved edits: Escape asks, and a second Escape does not throw them away', async () => {
    const { host, settle } = await setup();
    host.dirty.set(true);
    host.dialogOpen.set(true);
    await settle();
    escape();
    await settle();
    expect(q('[data-testid="dialog-discard"]')).not.toBeNull();
    escape();
    await settle();
    expect(host.dialogOpen()).toBe(true);
    button('تجاهل')!.click();
    await settle();
    expect(host.dialogOpen()).toBe(false);
  });

  it('a busy form does not close', async () => {
    const { host, settle } = await setup();
    host.busy.set(true);
    host.dialogOpen.set(true);
    await settle();
    escape();
    await settle();
    expect(host.dialogOpen()).toBe(true);
  });

  it('a confirmation is described, focuses «رجوع» and resolves the answer', async () => {
    const { host, settle } = await setup();
    const first = host.confirm().request();
    await settle();
    expect(centred()).toBe(0);
    expect(document.getElementById(win()!.getAttribute('aria-describedby')!)?.textContent).toBe('لا يمكن التراجع.');
    expect(document.activeElement?.textContent?.trim()).toBe('رجوع');
    escape();
    expect(await first).toBe(false);
    await settle();
    const second = host.confirm().request();
    await settle();
    button('حذف')!.click();
    expect(await second).toBe(true);
  });

  it('a reason is required, and its field has the first focus', async () => {
    const { host, settle } = await setup();
    const answer = host.reason().request();
    await settle();
    expect(centred()).toBe(0);
    const field = q<HTMLTextAreaElement>('[data-testid="reason-window"] textarea')!;
    expect(document.activeElement).toBe(field);
    button('إيقاف')!.click();
    await settle();
    expect(win()!.textContent).toContain('هذا الحقل مطلوب.');
    field.value = 'انتقلت الأسرة';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    button('إيقاف')!.click();
    expect(await answer).toBe('انتقلت الأسرة');
  });

  it('a quick form and a step form open in the side window too', async () => {
    const { host, settle } = await setup();
    host.quickOpen.set(true);
    await settle();
    expect(centred()).toBe(0);
    expect(q('[data-testid="quick"] #value')).not.toBeNull();
    host.quickOpen.set(false);
    host.wizardOpen.set(true);
    await settle();
    expect(centred()).toBe(0);
    expect(q('[data-testid="wizard"] #head')).not.toBeNull();
    expect(document.activeElement?.id).toBe('head');
    q<HTMLButtonElement>('[data-testid="wizard-next"] button')!.click();
    await settle();
    expect(q('[data-testid="wizard"] #phone')).not.toBeNull();
    expect(q('[data-testid="wizard-step-count"]')?.textContent).toContain('2');
  });
});
