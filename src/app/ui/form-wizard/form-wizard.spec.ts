import { InteractivityChecker } from '@angular/cdk/a11y';
import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AmsField } from '@ui/field/field';
import { AmsFormWizard, AmsWizardStep, type WizardErrors, type WizardStep } from './form-wizard';

@Component({
  imports: [AmsFormWizard, AmsWizardStep, AmsField],
  template: `<ams-form-wizard #wiz [(open)]="open" title="إضافة فرد" subtitle="أسرة محمد أحمد" [mode]="mode()" [steps]="steps"
      [validate]="validate" [errorMap]="errorMap" (saved)="saves = saves + 1">
      <ng-template amsWizardStep="basic"><ams-field label="الاسم الكامل" [(value)]="name" [error]="wiz.error('name')" /></ng-template>
      <ng-template amsWizardStep="id"><ams-field label="الرقم القومي" [(value)]="nid" [error]="wiz.error('nid')" /></ng-template>
      <ng-template amsWizardStep="edu"><p>اختياري</p></ng-template>
      <ng-template amsWizardStep="review"><dl data-testid="review"><dt>الاسم</dt><dd>{{ name }}</dd></dl></ng-template>
    </ams-form-wizard>`,
})
class Host {
  readonly open = signal(true);
  readonly mode = signal<'create' | 'edit'>('create');
  name = '';
  nid = '';
  saves = 0;
  readonly steps: readonly WizardStep[] = [
    { key: 'basic', title: 'البيانات الأساسية' },
    { key: 'id', title: 'الهوية' },
    { key: 'edu', title: 'التعليم والعمل', optional: true },
    { key: 'review', title: 'المراجعة', review: true },
  ];
  readonly errorMap = { 'FamilyMember.NationalIdTaken': { step: 'id', field: 'nid' } };
  readonly validate = (key: string): WizardErrors =>
    key === 'basic' && !this.name.trim() ? { name: 'الاسم مطلوب.' } : key === 'id' && this.nid.length !== 14 ? { nid: 'الرقم القومي 14 رقمًا.' } : {};
  readonly wiz = viewChild.required(AmsFormWizard);
}

const settle = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
  for (let i = 0; i < 2; i++) {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
  }
};

/** RD2 (A6 / M6, M7): the stepped side panel - per-step checks, jump rules, «حفظ الآن», review, server errors. */
describe('ams-form-wizard (RD2 M6)', () => {
  beforeEach(() => {
    const focusable = (el: HTMLElement) => !(el as HTMLButtonElement).disabled && (el.tabIndex >= 0 || el instanceof HTMLButtonElement || el instanceof HTMLInputElement);
    TestBed.configureTestingModule({
      providers: [{ provide: InteractivityChecker, useValue: { isFocusable: focusable, isTabbable: focusable, isVisible: () => true, isDisabled: () => false } }],
    });
  });
  afterEach(() => document.body.querySelectorAll('[role="dialog"]').forEach((e) => e.remove()));

  async function setup(mode: 'create' | 'edit' = 'create') {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.mode.set(mode);
    document.body.append(fixture.nativeElement);
    await settle(fixture);
    const panel = () => document.querySelector<HTMLElement>('.ams-wizard')!;
    const click = async (testId: string) => {
      const el = panel().querySelector<HTMLElement>(`[data-testid="${testId}"]`);
      (el instanceof HTMLButtonElement ? el : el?.querySelector('button'))?.click();
      await settle(fixture);
    };
    const stepState = (key: string) => panel().querySelector(`[data-step-key="${key}"]`)?.getAttribute('data-step-state');
    const current = () => panel().querySelector('.ams-wizard__pane')?.getAttribute('data-step');
    return { fixture, host: fixture.componentInstance, panel, click, stepState, current };
  }

  it('shows «الخطوة 1 من 4», the step list with its states and a progress bar', async () => {
    const { panel, stepState } = await setup();
    expect(panel().querySelector('[data-testid="wizard-step-count"]')?.textContent?.replace(/\s+/g, ' ')).toContain('الخطوة 1 من 4');
    expect(stepState('basic')).toBe('required');
    expect(stepState('edu')).toBe('optional');
    expect(stepState('review')).toBe('review');
    expect(panel().querySelector('[role="progressbar"]')).not.toBeNull();
  });

  it('«التالي» checks the step: an empty name stays on the step, marks it «ناقص» and shows the error under the field', async () => {
    const { click, stepState, current, panel } = await setup();
    await click('wizard-next');
    expect(current()).toBe('basic');
    expect(stepState('basic')).toBe('invalid');
    expect(panel().textContent).toContain('الاسم مطلوب.');
    expect(panel().querySelector('[aria-invalid="true"]')).not.toBeNull();
  });

  it('create mode: a later step can be reached only through valid steps', async () => {
    const { host, fixture, panel, current } = await setup();
    (panel().querySelector('[data-step-key="review"]') as HTMLButtonElement).click();
    await settle(fixture);
    expect(current()).toBe('basic');
    host.name = 'فاطمة';
    host.nid = '29001010112345';
    (panel().querySelector('[data-step-key="review"]') as HTMLButtonElement).click();
    await settle(fixture);
    expect(current()).toBe('review');
    expect(panel().querySelector('[data-testid="review"]')?.textContent).toContain('فاطمة');
  });

  it('edit mode: any step is reachable and «حفظ الآن» saves from a middle step', async () => {
    const { host, fixture, panel, current, click } = await setup('edit');
    host.name = 'فاطمة';
    host.nid = '29001010112345';
    (panel().querySelector('[data-step-key="edu"]') as HTMLButtonElement).click();
    await settle(fixture);
    expect(current()).toBe('edu');
    await click('wizard-save-now');
    expect(host.saves).toBe(1);
  });

  it('closed through the host\'s `open` input (a save that closes it), it reopens on the first step', async () => {
    const { host, fixture, panel, current } = await setup('edit');
    (panel().querySelector('[data-step-key="edu"]') as HTMLButtonElement).click();
    await settle(fixture);
    expect(current()).toBe('edu');
    host.open.set(false);
    await settle(fixture);
    host.open.set(true);
    await settle(fixture);
    expect(current()).toBe(host.steps[0].key);
  });

  it('«حفظ» checks every step and jumps to the first invalid one', async () => {
    const { host, fixture, panel, current, stepState } = await setup('edit');
    host.name = 'فاطمة';
    (panel().querySelector('[data-step-key="review"]') as HTMLButtonElement).click();
    await settle(fixture);
    (panel().querySelector('[data-testid="wizard-save"]') as HTMLElement).querySelector('button')!.click();
    await settle(fixture);
    expect(host.saves).toBe(0);
    expect(current()).toBe('id');
    expect(stepState('id')).toBe('invalid');
  });

  it('M7: a server error lands on its mapped step with the Arabic detail under the field', async () => {
    const { host, fixture, panel, current, stepState } = await setup();
    host.wiz().applyServerError({ title: 'FamilyMember.NationalIdTaken', detail: 'هذا الرقم القومي مسجَّل بالفعل.' });
    await settle(fixture);
    expect(current()).toBe('id');
    expect(stepState('id')).toBe('invalid');
    expect(panel().textContent).toContain('هذا الرقم القومي مسجَّل بالفعل.');
  });

  it('the slide-in animation is on the panel element (applied once, on open), not on the step pane', async () => {
    const { panel } = await setup();
    expect(panel().classList.contains('ams-wizard')).toBe(true);
    expect(panel().querySelector('.ams-wizard__pane')?.getAttribute('style') ?? '').not.toContain('animation');
  });
});
