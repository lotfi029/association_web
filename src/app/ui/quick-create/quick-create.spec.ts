import { InteractivityChecker } from '@angular/cdk/a11y';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AmsQuickCreate } from './quick-create';

@Component({
  imports: [AmsQuickCreate],
  template: `<ams-quick-create [(open)]="open" [(detailed)]="detailed" title="صنف جديد" [showMore]="showMore()" [detailsInline]="inline()" [startDetailed]="startDetailed()" (saved)="saves = saves + 1" (more)="mores = mores + 1">
    <input id="name" aria-label="الاسم" />
    <div qcDetails><input id="extra" aria-label="الوصف" /></div>
  </ams-quick-create>`,
})
class Host {
  readonly open = signal(true);
  readonly detailed = signal(false);
  readonly showMore = signal(true);
  readonly inline = signal(true);
  readonly startDetailed = signal(false);
  saves = 0;
  mores = 0;
}

const settle = async (fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
  fixture.detectChanges();
  await fixture.whenStable();
  await new Promise((r) => setTimeout(r, 0));
  fixture.detectChanges();
};
const more = () => document.querySelector<HTMLButtonElement>('[data-testid="quick-more"] button');

/** FW: the floating create window - the required fields first, «المزيد من التفاصيل» grows it (or hands over). */
describe('ams-quick-create (FW)', () => {
  beforeEach(() => {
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

  it('opens quick: the required fields only, then «المزيد من التفاصيل» grows it and moves focus into the new fields', async () => {
    const { fixture, host } = await setup();
    expect(document.getElementById('name')).not.toBeNull();
    expect(document.getElementById('extra')).toBeNull();
    more()!.click();
    await settle(fixture);
    expect(host.detailed()).toBe(true);
    expect(document.getElementById('extra')).not.toBeNull();
    expect(more()).toBeNull();
    expect(document.activeElement?.id).toBe('extra');
  });

  it('starts quick again after a close', async () => {
    const { fixture, host } = await setup((h) => h.startDetailed.set(true));
    expect(document.getElementById('extra')).not.toBeNull();
    host.startDetailed.set(false);
    host.open.set(false);
    await settle(fixture);
    host.open.set(true);
    await settle(fixture);
    expect(host.detailed()).toBe(false);
    expect(document.getElementById('extra')).toBeNull();
  });

  it('opens detailed when startDetailed is set while it was closed (an edit shows every field)', async () => {
    const { fixture, host } = await setup((h) => h.open.set(false));
    host.startDetailed.set(true);
    await settle(fixture);
    host.open.set(true);
    await settle(fixture);
    expect(host.detailed()).toBe(true);
    expect(document.getElementById('extra')).not.toBeNull();
  });

  it('hides «المزيد» when the entity has no optional field', async () => {
    await setup((h) => h.showMore.set(false));
    expect(more()).toBeNull();
  });

  it('with detailsInline off, «المزيد» closes the window and emits more', async () => {
    const { fixture, host } = await setup((h) => h.inline.set(false));
    more()!.click();
    await settle(fixture);
    expect(host.mores).toBe(1);
    expect(host.open()).toBe(false);
  });
});
