import { ApplicationRef, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    const buttons = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('th .ams-sort')];
    expect(buttons.length).toBe(2);
    buttons[1].click();
    expect(fixture.componentInstance.asked).toEqual(['qty']);
    expect(buttons[1].querySelector('[aria-hidden="true"]')!.textContent).toBe('↕');
  });
});

@Component({
  imports: [AmsButton, AmsCellTemplateDirective, AmsTable],
  template: `
    <ams-table [asList]="true" [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText">
      <ng-template amsCellTemplate="do"><ams-button>صرف</ams-button></ng-template>
    </ams-table>
  `,
})
class ListHost {
  readonly columns = [{ key: 'name', label: 'الاسم' }, { key: 'note', label: 'ملاحظة' }, { key: 'do', label: 'الإجراء', stackRole: 'action' as const }];
  readonly rows = signal([{ id: '1' }]);
  readonly rowId = (r: { id: string }) => r.id;
  readonly cellText = (_: unknown, key: string) => (key === 'name' ? 'سكر' : 'تمت المراجعة مع مسؤول المخزن ومندوب الجمعية');
}

@Component({
  imports: [AmsTable],
  template: `<ams-table [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText" />`,
})
class FreshRowsHost {
  readonly columns = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((key) => ({ key, label: key }));
  readonly rows = () => [{ id: '1' }];
  readonly rowId = (r: { id: string }) => r.id;
  readonly cellText = (_: unknown, key: string) => key;
}

describe('ams-table: the list of its page', () => {
  beforeEach(() => {
    window.matchMedia ??= ((query: string) =>
      ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('keeps a short text whole and cuts a long one, which its title then shows; the buttons of a row stand together', () => {
    const fixture = TestBed.createComponent(ListHost);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect([...el.querySelectorAll('.ams-cell')].map((c) => [c.classList.contains('ams-cell--whole'), c.getAttribute('title')])).toEqual([[true, ''], [false, 'تمت المراجعة مع مسؤول المخزن ومندوب الجمعية']]);
    expect(el.querySelector('td:last-child .ams-table__acts button')!.textContent!.trim()).toBe('صرف');
    // Its own scrolling area on a page frame: it stands in no `ams-list-frame`.
    expect(el.querySelector('.ams-tablewrap')!.classList.contains('ams-frame-scroll')).toBe(true);
  });

  it('is cards while its room is narrower than it needs, and a table again when there is enough', () => {
    let room = 400;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.localName === 'table' ? Math.max(room, 520) : room;
    });
    const fixture = TestBed.createComponent(ListHost);
    const look = () => {
      fixture.componentInstance.rows.set([{ id: '1' }]);
      fixture.detectChanges();
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector('table') ? 'table' : 'cards';
    };
    expect(look()).toBe('cards');
    room = 519;
    expect(look()).toBe('cards');
    room = 520;
    expect(look()).toBe('table');
  });

  it('says what stands over its rows: the titles, whose last one holds the button of the columns', () => {
    const fixture = TestBed.createComponent<AmsTable<{ id: string }>>(AmsTable);
    for (const [name, value] of Object.entries({ asList: true, columns: [{ key: 'name', label: 'الاسم' }], rows: [], rowId: (r: { id: string }) => r.id, cellText: () => '' })) fixture.componentRef.setInput(name, value);
    const withButton = fixture.componentInstance.head();
    fixture.componentRef.setInput('customizable', false);
    expect([withButton, fixture.componentInstance.head()]).toEqual([43, 43]);
    fixture.componentRef.setInput('customizable', true);
    fixture.componentRef.setInput('rows', [{ id: '1' }]);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('th:last-child button')!.getAttribute('aria-label')).toBe('تخصيص الأعمدة');
  });

  describe('with a table\'s room on a desktop', () => {
    const WIDE = [
      { key: 'name', label: 'الاسم', stackRole: 'main' as const },
      { key: 'village', label: 'القرية', drops: 1 },
      { key: 'day', label: 'التاريخ' },
      { key: 'who', label: 'سجّله', hideAt: 'tablet' as const },
      { key: 'note', label: 'ملاحظة' },
      { key: 'status', label: 'الحالة', stackRole: 'end' as const },
      { key: 'do', label: 'الإجراء', stackRole: 'action' as const },
    ];
    /** A table that takes 160px for each column, and 130px once its columns stand closer; `at.widths` says another width by a column's title. */
    function setup(room: number, inputs: Record<string, unknown> = {}, widths: Readonly<Record<string, number>> = {}) {
      const at = { room, widths };
      vi.stubGlobal('innerWidth', 1366);
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => at.room);
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
        const width = (th: Element) => at.widths[th.textContent!.trim()] ?? (this.closest('.ams-table-shell--close') ? 130 : 160);
        if (this.localName === 'th') return width(this);
        return this.localName === 'table' ? Math.max(at.room, [...this.querySelectorAll('thead th')].reduce((sum, th) => sum + width(th), 0)) : at.room;
      });
      const fixture = TestBed.createComponent<AmsTable<{ id: string }>>(AmsTable);
      const set = (all: Record<string, unknown>) => {
        for (const [name, value] of Object.entries(all)) fixture.componentRef.setInput(name, value);
        for (let i = 0; i < 9; i++) TestBed.inject(ApplicationRef).tick();
      };
      TestBed.inject(ApplicationRef).attachView(fixture.componentRef.hostView);
      set({ asList: true, columns: WIDE, rows: [{ id: '1' }], rowId: (r: { id: string }) => r.id, cellText: (_: unknown, key: string) => key, ...inputs });
      const el = fixture.nativeElement as HTMLElement;
      const titles = () => (el.querySelector('table') ? [...el.querySelectorAll('thead th')].map((th) => [...th.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim()) : 'cards');
      return { at, set, titles, el };
    }
    afterEach(() => vi.unstubAllGlobals());

    it('leaves its least important columns out one by one, never its name, its state or its buttons, and stays a table', () => {
      expect(setup(1100).titles()).toEqual(['الاسم', 'التاريخ', 'سجّله', 'ملاحظة', 'الحالة', 'الإجراء']);
      expect(setup(800).titles()).toEqual(['الاسم', 'التاريخ', 'ملاحظة', 'الحالة', 'الإجراء']);
    });

    it('brings them back with the room, on paper, and for who chooses the columns', () => {
      const t = setup(800);
      t.at.room = 1200;
      t.set({ rows: [{ id: '2' }] });
      expect(t.titles().length).toBe(7);
      const other = setup(800);
      window.dispatchEvent(new Event('beforeprint'));
      expect(other.titles().length).toBe(7);
      window.dispatchEvent(new Event('afterprint'));
    });

    it('brings them back in the same room when other rows need less of it', () => {
      const t = setup(800, {}, { 'ملاحظة': 400 });
      expect(t.titles()).not.toContain('القرية');
      t.at.widths = { 'الاسم': 110, 'القرية': 110, 'التاريخ': 110, 'سجّله': 110, 'ملاحظة': 110, 'الحالة': 110, 'الإجراء': 110 };
      t.set({ rows: [{ id: '2' }] });
      expect(t.titles()).toEqual(['الاسم', 'القرية', 'التاريخ', 'سجّله', 'ملاحظة', 'الحالة', 'الإجراء']);
    });

    it('gives the room a wide column leaves to those that went before it, the most important first', () => {
      // 1140 of 1000: without the village and who wrote it 40 are still missing; without the note as well 360 are free.
      const t = setup(1000, {}, { 'الاسم': 200, 'القرية': 50, 'التاريخ': 120, 'سجّله': 50, 'ملاحظة': 400, 'الحالة': 120, 'الإجراء': 200 });
      expect(t.titles()).toEqual(['الاسم', 'القرية', 'التاريخ', 'سجّله', 'الحالة', 'الإجراء']);
      // Only one of them fits: the village, whose `drops` is the lowest, stays out.
      t.at.widths = { 'الاسم': 200, 'القرية': 150, 'التاريخ': 120, 'سجّله': 150, 'ملاحظة': 400, 'الحالة': 120, 'الإجراء': 200 };
      t.at.room = 850;
      t.set({ rows: [{ id: '2' }] });
      expect(t.titles()).toEqual(['الاسم', 'التاريخ', 'سجّله', 'الحالة', 'الإجراء']);
    });

    it('new rows leave a person\'s own choice of columns as it is', () => {
      const t = setup(800);
      t.el.querySelector<HTMLElement>('[aria-label="تخصيص الأعمدة"]')!.click();
      t.set({});
      t.el.querySelector<HTMLElement>('.ams-pop__item[aria-label="التاريخ"]')!.click();
      t.set({});
      const chosen = ['الاسم', 'ملاحظة', 'الحالة', 'الإجراء'];
      expect(t.titles()).toEqual(chosen);
      t.set({ rows: [{ id: '2' }] });
      expect(t.titles()).toEqual(chosen);
    });

    it('with columns that all must stay they stand closer first, and are cards only when that is not enough', () => {
      const report = setup(950, { dropsColumns: false });
      expect([report.titles().length, !!report.el.querySelector('.ams-table-shell--close')]).toEqual([7, true]);
      expect(setup(800, { dropsColumns: false }).titles()).toBe('cards');
    });

    it('shows the button of its columns where a row opens nothing, so what is left out can be reached', () => {
      const button = (inputs: Record<string, unknown>, room = 800) => !!setup(room, { customizable: false, ...inputs }).el.querySelector('[aria-label="تخصيص الأعمدة"]');
      expect([button({ interactiveRows: false }), button({ interactiveRows: true }), button({ interactiveRows: false }, 1200)]).toEqual([true, false, false]);
    });

    it('a column that `asks` gives way only while the text of another one is cut, and again when there is room', () => {
      const widest = 1000; // from this room on nothing is cut
      const t = setup(900, { columns: [{ key: 'name', label: 'الاسم', stackRole: 'main' }, { key: 'village', label: 'القرية' }, { key: 'roles', label: 'الأدوار', drops: 1, asks: 144 }], cellText: (_: unknown, key: string) => (key === 'roles' ? 'roles '.repeat(9) : key) });
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(20);
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return t.at.room < widest || this.textContent!.startsWith('roles') ? 40 : 20;
      });
      const gives = () => {
        t.set({ rows: [{ id: String(Math.random()) }] });
        return !!t.el.querySelector('.ams-table-shell--yields');
      };
      expect(gives()).toBe(true);
      expect(t.titles()).toEqual(['الاسم', 'القرية', 'الأدوار']);
      t.at.room = widest;
      // Its own long text is no reason.
      expect(gives()).toBe(false);
    });

    it('settles where a page hands it a new list of the same rows on every check', () => {
      setup(800); // the widths
      const fixture = TestBed.createComponent(FreshRowsHost);
      TestBed.inject(ApplicationRef).attachView(fixture.componentRef.hostView);
      for (let i = 0; i < 3; i++) {
        fixture.changeDetectorRef.markForCheck();
        TestBed.inject(ApplicationRef).tick();
        expect((fixture.nativeElement as HTMLElement).querySelectorAll('thead th').length).toBe(5);
      }
    });

    it('is cards at once where the place has no room for a table', () => {
      expect(setup(700).titles()).toBe('cards');
    });
  });

  it('is a table on paper: it has turned back by the time the browser takes the paper, which waits for nothing', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 400);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.localName === 'table' ? 520 : 400;
    });
    const fixture = TestBed.createComponent(ListHost);
    TestBed.inject(ApplicationRef).tick();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('table')).toBeNull();
    window.dispatchEvent(new Event('beforeprint'));
    expect(el.querySelector('table')).not.toBeNull();
    window.dispatchEvent(new Event('afterprint'));
    TestBed.inject(ApplicationRef).tick();
    expect(el.querySelector('table')).toBeNull();
  });

  it('as cards the scrolling part has the name of the table and takes the keyboard, as the table has', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 400);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => 520);
    const fixture = TestBed.createComponent(ListHost);
    TestBed.inject(ApplicationRef).tick();
    const region = (fixture.nativeElement as HTMLElement).querySelector('.ams-table-cards')!.parentElement!;
    expect(['role', 'aria-label', 'tabindex'].map((a) => region.getAttribute(a))).toEqual(['region', 'جدول البيانات', '0']);
  });
});

@Component({
  imports: [AmsTable],
  template: `<ams-table [columns]="columns" [rows]="rows" [rowId]="rowId" [cellText]="cellText" />`,
})
class RowHeadHost {
  readonly columns = [{ key: 'name', label: 'الاسم', rowHeader: true }, { key: 'qty', label: 'الرصيد' }];
  readonly rows = [{ id: '1' }];
  readonly rowId = (r: { id: string }) => r.id;
  readonly cellText = (_: unknown, key: string) => key;
}

describe('ams-table: the column that names its row', () => {
  it('is the title of the row for a screen reader', () => {
    window.matchMedia ??= ((query: string) =>
      ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList);
    const fixture = TestBed.createComponent(RowHeadHost);
    fixture.detectChanges();
    const cells = [...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr > *')];
    expect(cells.map((c) => [c.localName, c.getAttribute('scope'), c.textContent!.trim()])).toEqual([['th', 'row', 'name'], ['td', null, 'qty']]);
    TestBed.resetTestingModule();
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
    window.matchMedia = ((query: string) => ({ matches: query !== 'print', media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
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
