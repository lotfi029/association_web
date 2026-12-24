import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AmsButton } from '@ui/button/button';
import { AmsCellTemplateDirective, AmsTable } from './table';

@Component({
  imports: [AmsButton, AmsCellTemplateDirective, AmsTable],
  template: `
    <ams-table [columns]="columns" [rows]="rows" [rowId]="rowId" [cellText]="cellText" (rowClicked)="opened.push($event.id)">
      <ng-template amsCellTemplate="actions"><ams-button (click)="presses = presses + 1">تعطيل</ams-button></ng-template>
    </ams-table>
  `,
})
class Host {
  readonly columns = [
    { key: 'name', label: 'الاسم' },
    { key: 'actions', label: 'إجراءات' },
  ];
  readonly rows = [{ id: '1', name: 'أ' }];
  readonly rowId = (r: { id: string }) => r.id;
  readonly cellText = (r: { name: string }) => r.name;
  readonly opened: string[] = [];
  presses = 0;
}

describe('ams-table: a press on a button in a row is the button\'s own', () => {
  beforeEach(() => {
    // ams-table switches to cards on a narrow viewport; jsdom has no matchMedia.
    window.matchMedia ??= ((query: string) =>
      ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList);
  });
  afterEach(() => TestBed.resetTestingModule());

  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const row = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-row-id="1"]')!;
    const enter = (on: HTMLElement) => {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      on.dispatchEvent(event);
      return event;
    };
    return { host: fixture.componentInstance, row, button: row.querySelector('button')!, enter };
  }

  it('a click or an Enter on the button does not open the row, and Enter still reaches the button', () => {
    const { host, button, enter } = setup();
    button.click();
    expect(enter(button).defaultPrevented).toBe(false);
    expect(host.presses).toBe(1);
    expect(host.opened).toEqual([]);
  });

  it('a click or an Enter on the row opens it', () => {
    const { host, row, enter } = setup();
    row.querySelector('td')!.click();
    enter(row);
    expect(host.opened).toEqual(['1', '1']);
  });
});
