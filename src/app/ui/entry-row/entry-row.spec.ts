import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsEntryRow } from './entry-row';

@Component({
  imports: [AmsEntryRow],
  template: `
    <ams-entry-row name="أرز" note="المخطط 5 كجم"><input aria-label="المستهلك" /></ams-entry-row>
    <ams-entry-row name="زيت"><input aria-label="المستهلك" /></ams-entry-row>
  `,
})
class Host {}

describe('AmsEntryRow', () => {
  it('groups the fields of one item under its name, with a line about it', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const rows = [...(fixture.nativeElement as HTMLElement).querySelectorAll('[role="group"]')];
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual(['أرز', 'زيت']);
    expect(rows.map((r) => r.querySelectorAll('input').length)).toEqual([1, 1]);
    expect(rows[0].textContent).toContain('المخطط 5 كجم');
    expect(rows[1].querySelector('span')).toBeNull();
  });
});
