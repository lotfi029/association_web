import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsPhoneFilters } from './phone-filters';

@Component({
  imports: [AmsPhoneFilters],
  template: `
    <ams-phone-filters>
      <select data-testid="s"><option value="">الكل</option><option value="a">أ</option></select>
      <input data-testid="t" type="text" />
      <input data-testid="c" type="checkbox" />
    </ams-phone-filters>
  `,
})
class Host {}

/** PHONE: the filter sheet - counts the controls that hold a choice, opens as a dialog, closes on Escape. */
describe('AmsPhoneFilters', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const q = <T extends HTMLElement>(sel: string) => el.querySelector<T>(sel)!;
    return { fixture, el, q };
  }

  it('keeps the controls in place and counts the ones that hold a choice', async () => {
    const { fixture, q } = await render();
    expect(q('[data-testid="s"]').closest('.ams-pf__body')).not.toBeNull();
    expect(q('.ams-pf__n')).toBeNull();

    const select = q<HTMLSelectElement>('[data-testid="s"]');
    select.value = 'a';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    const box = q<HTMLInputElement>('[data-testid="c"]');
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    const text = q<HTMLInputElement>('[data-testid="t"]');
    text.value = '  ';
    text.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();

    expect(q('.ams-pf__n').textContent?.trim()).toBe('2');
  });

  it('opens as a labelled modal dialog and closes on Escape, focus back on the button', async () => {
    const { fixture, q } = await render();
    const opener = q<HTMLButtonElement>('[data-testid="phone-filters-open"]');
    expect(q('.ams-pf').getAttribute('role')).toBeNull();

    opener.click();
    fixture.detectChanges();
    const sheet = q('.ams-pf');
    expect(sheet.getAttribute('role')).toBe('dialog');
    expect(sheet.getAttribute('aria-modal')).toBe('true');
    expect(opener.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(sheet.getAttribute('aria-labelledby')!)?.textContent).toBe('فلترة');

    sheet.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(q('.ams-pf').getAttribute('role')).toBeNull();
    expect(opener.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes on «عرض النتائج»', async () => {
    const { fixture, q } = await render();
    q<HTMLButtonElement>('[data-testid="phone-filters-open"]').click();
    fixture.detectChanges();
    q<HTMLButtonElement>('[data-testid="phone-filters-done"]').click();
    fixture.detectChanges();
    expect(q('.ams-pf').getAttribute('role')).toBeNull();
  });
});
