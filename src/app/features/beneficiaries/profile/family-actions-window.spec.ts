import { InteractivityChecker } from '@angular/cdk/a11y';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { type FamilyAction, FamilyActionsWindow } from './family-actions-window';

@Component({
  imports: [FamilyActionsWindow],
  template: `<button type="button" id="more" (click)="open.set(true)">المزيد</button>
    <app-family-actions-window [(open)]="open" familyName="أسرة محمود" [actions]="actions" (picked)="onPicked($event)" />`,
})
class Host {
  readonly open = signal(false);
  readonly actions: readonly FamilyAction[] = [
    { id: 'edit', label: 'تعديل', detail: 'الاسم والعنوان والهاتف' },
    { id: 'delete', label: 'حذف', danger: true },
  ];
  readonly picks: { id: string; windowOpen: boolean; focus: string | undefined }[] = [];
  onPicked(id: string): void {
    this.picks.push({ id, windowOpen: !!document.querySelector('[role="dialog"]'), focus: document.activeElement?.id });
  }
}

/** BRD: «المزيد» as a side window. */
describe('FamilyActionsWindow', () => {
  afterEach(() => document.querySelectorAll('[data-spec-host]').forEach((e) => e.remove()));

  async function setup() {
    const usable = () => true;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: InteractivityChecker, useValue: { isFocusable: usable, isTabbable: usable, isVisible: usable, isDisabled: () => false } },
      ],
    });
    const fixture = TestBed.createComponent(Host);
    const el: HTMLElement = fixture.nativeElement;
    el.setAttribute('data-spec-host', '');
    document.body.append(el);
    fixture.detectChanges();
    const settle = async () => {
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r, 0));
      fixture.detectChanges();
    };
    const more = el.querySelector<HTMLButtonElement>('#more')!;
    more.focus();
    more.click();
    await settle();
    return { fixture, el, settle };
  }

  it('is the side window, named, with one button per action and no «حفظ»', async () => {
    const { el } = await setup();
    const win = el.querySelector<HTMLElement>('[data-testid="drawer-window"]')!;
    expect(document.getElementById(win.getAttribute('aria-labelledby')!)?.textContent).toContain('إجراءات على الأسرة');
    expect(win.textContent).toContain('أسرة محمود');
    expect([...win.querySelectorAll('[data-action-id]')].map((b) => b.getAttribute('data-action-id'))).toEqual(['edit', 'delete']);
    expect(win.querySelector('[data-testid="dialog-save"]')).toBeNull();
  });

  it('reports the action only after it closed and focus is back on «المزيد»', async () => {
    const { fixture, el, settle } = await setup();
    el.querySelector<HTMLButtonElement>('[data-action-id="edit"]')!.click();
    await settle();
    expect(fixture.componentInstance.picks).toEqual([{ id: 'edit', windowOpen: false, focus: 'more' }]);
  });
});
