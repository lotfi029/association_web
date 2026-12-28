import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AmsButton } from '@ui/button/button';
import { AmsCellTemplateDirective, AmsTable, TableSort } from './table';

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

@Component({
  imports: [AmsTable],
  template: `<ams-table [columns]="columns" [rows]="rows" [rowId]="rowId" [cellText]="cellText" [sort]="sort()" (sortChanged)="asked.push($event)" />`,
})
class SortHost {
  readonly columns = [
    { key: 'name', label: 'الاسم', sortable: true },
    { key: 'qty', label: 'الرصيد', sortable: true },
    { key: 'note', label: 'ملاحظة' },
  ];
  readonly rows = [{ id: '1', name: 'أ' }];
  readonly rowId = (r: { id: string }) => r.id;
  readonly cellText = (r: { name: string }) => r.name;
  readonly sort = signal<TableSort | null>(null);
  readonly asked: string[] = [];
}

describe('ams-table: sortable titles', () => {
  beforeEach(() => {
    window.matchMedia ??= ((query: string) =>
      ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList);
  });
  afterEach(() => TestBed.resetTestingModule());

  it('shows ↕ on every sortable title, ↑ or ↓ on the one in use, and announces it as sorted', () => {
    const fixture = TestBed.createComponent(SortHost);
    const titles = () => {
      fixture.detectChanges();
      return [...(fixture.nativeElement as HTMLElement).querySelectorAll('th')].map((th) => `${th.textContent!.trim()} ${th.getAttribute('aria-sort')}`);
    };
    expect(titles()).toEqual(['الاسم↕ none', 'الرصيد↕ none', 'ملاحظة null']);
    fixture.componentInstance.sort.set({ key: 'qty', descending: false });
    expect(titles()).toEqual(['الاسم↕ none', 'الرصيد↑ ascending', 'ملاحظة null']);
    fixture.componentInstance.sort.set({ key: 'qty', descending: true });
    expect(titles()).toEqual(['الاسم↕ none', 'الرصيد↓ descending', 'ملاحظة null']);
  });

  it('a click on a sortable title asks to sort by it; the mark is not read out', () => {
    const fixture = TestBed.createComponent(SortHost);
    fixture.detectChanges();
    const buttons = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('th button')];
    expect(buttons.length).toBe(2);
    buttons[1].click();
    expect(fixture.componentInstance.asked).toEqual(['qty']);
    expect(buttons[1].querySelector('[aria-hidden="true"]')!.textContent).toBe('↕');
  });
});

@Component({
  imports: [AmsTable],
  template: `<ams-table [stack]="true" [selectable]="true" [(selectedIds)]="chosen" [columns]="columns" [rows]="rows" [rowId]="rowId" [cellText]="cellText" (rowClicked)="opened.push($event.id)" />`,
})
class StackHost {
  readonly columns = [{ key: 'name', label: 'الاسم', stackRole: 'main' as const }];
  readonly rows = [{ id: '1', name: 'أ' }];
  readonly rowId = (r: { id: string }) => r.id;
  readonly cellText = (r: { name: string }) => r.name;
  readonly chosen = signal<ReadonlySet<string>>(new Set());
  readonly opened: string[] = [];
}

describe('ams-table: a phone\'s stacked cards', () => {
  const before = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => {
    window.matchMedia = before;
    TestBed.resetTestingModule();
  });

  it('a card is chosen by its own box, which does not open it', () => {
    const fixture = TestBed.createComponent(StackHost);
    fixture.detectChanges();
    const box = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.ams-table-card--stack [role="checkbox"]')!;
    box.click();
    fixture.detectChanges();
    expect([...fixture.componentInstance.chosen()]).toEqual(['1']);
    expect(box.getAttribute('aria-checked')).toBe('true');
    expect(fixture.componentInstance.opened).toEqual([]);
  });
});
