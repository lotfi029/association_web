import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { AmsButton } from './button';

@Component({
  imports: [AmsButton],
  template: `<form (submit)="sent($event)">
    <ams-button type="submit" [disabled]="off()" [reason]="why()" [busy]="busy()" (click)="pressed()">حفظ</ams-button>
  </form>`,
})
class Host {
  readonly off = signal(false);
  readonly why = signal('');
  readonly busy = signal(false);
  readonly pressed = vi.fn();
  readonly sent = vi.fn((e: Event) => e.preventDefault());
}

function setup(state: { off?: boolean; why?: string; busy?: boolean } = {}) {
  const fixture = TestBed.createComponent(Host);
  const host = fixture.componentInstance;
  host.off.set(state.off ?? false);
  host.why.set(state.why ?? '');
  host.busy.set(state.busy ?? false);
  fixture.detectChanges();
  document.body.append(fixture.nativeElement);
  const root = fixture.nativeElement as HTMLElement;
  const button = root.querySelector('button')!;
  button.click();
  return { root, button, calls: [host.pressed.mock.calls.length, host.sent.mock.calls.length] };
}

describe('ams-button', () => {
  it('presses and submits', () => {
    const { button, calls } = setup();
    expect(calls).toEqual([1, 1]);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    expect(button.hasAttribute('title')).toBe(false);
  });

  it('that is off does nothing', () => {
    const { button, calls } = setup({ off: true });
    expect(button.disabled).toBe(true);
    expect(calls).toEqual([0, 0]);
  });

  it('that is off with a reason can be reached, says why, and still does nothing', () => {
    const { root, button, calls } = setup({ off: true, why: 'اختر المخزن أولًا.' });
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.title).toBe('اختر المخزن أولًا.');
    expect(root.querySelector(`#${button.getAttribute('aria-describedby')}`)?.textContent).toBe('اختر المخزن أولًا.');
    expect(button.textContent?.trim()).toBe('حفظ');
    expect(calls).toEqual([0, 0]);
  });

  it('keeps a reason to itself while it is on', () => {
    const { button, calls } = setup({ why: 'اختر المخزن أولًا.' });
    expect(button.hasAttribute('title')).toBe(false);
    expect(calls).toEqual([1, 1]);
  });

  it('that is working keeps its label and focus, and a second press does nothing', () => {
    const { button, calls } = setup({ busy: true });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.disabled).toBe(false);
    expect(button.textContent?.trim()).toBe('حفظ');
    expect(calls).toEqual([0, 0]);
  });
});
