import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsCellTemplateDirective } from '@ui/table/table';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AmsPagedTable } from './paged-table';

interface Row {
  readonly id: string;
  readonly name: string;
  readonly status: string;
}

@Component({
  imports: [AmsPagedTable, AmsCellTemplateDirective],
  template: `
    <ams-paged-table
      [columns]="columns"
      [rows]="rows"
      [rowId]="rowId"
      [cellText]="cellText"
      [page]="page()"
      [pageSize]="20"
      [totalCount]="45"
      [interactiveRows]="false"
      (pageChanged)="page.set($event.page)"
    >
      <ng-template [amsCellTemplate]="'status'" let-row><b class="custom-cell">{{ row.status }}!</b></ng-template>
    </ams-paged-table>
  `,
})
class Host {
  readonly columns = [
    { key: 'name', label: 'الاسم' },
    { key: 'status', label: 'الحالة' },
  ];
  readonly rows: readonly Row[] = [
    { id: '1', name: 'أ', status: 'مسودة' },
    { id: '2', name: 'ب', status: 'معتمد' },
  ];
  readonly rowId = (r: Row) => r.id;
  readonly cellText = (r: Row, key: string) => String(r[key as keyof Row]);
  readonly page = signal(1);
}

describe('ams-paged-table', () => {
  beforeEach(() => {
    // ams-table switches to cards on a narrow viewport; jsdom has no matchMedia.
    window.matchMedia ??= ((query: string) =>
      ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList);
  });
  afterEach(() => TestBed.resetTestingModule());

  it('renders the caller\'s amsCellTemplate inside the wrapped table (W12 forwarding)', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const custom = [...fixture.nativeElement.querySelectorAll('.custom-cell')].map((b: Element) => b.textContent);
    expect(custom).toContain('مسودة!');
    expect(custom).toContain('معتمد!');
  });

  it('as the list of an ams-list-frame it leaves its pager under the rows that scroll', () => {
    @Component({
      imports: [AmsListFrame, AmsPagedTable],
      template: `
        <ams-list-frame heading="الأصناف" testId="x" [rowCount]="1">
          <ams-paged-table [asList]="true" [columns]="columns" [rows]="rows" [rowId]="rowId" [cellText]="cellText" [page]="1" [pageSize]="20" [totalCount]="45" />
        </ams-list-frame>
      `,
    })
    class InList extends Host {}
    const fixture = TestBed.createComponent(InList);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('ams-pager').length).toBe(1);
    expect(el.querySelector('.ams-list__rows ams-table')).not.toBeNull();
    expect(el.querySelector('.ams-list__rows ams-pager')).toBeNull();
    // The list scrolls the rows, not the table inside it.
    expect(el.querySelectorAll('.ams-frame-scroll').length).toBe(1);
  });

  it('pages through ams-pager and keeps its pageChanged output', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('ams-pager nav[data-testid="list-pager"]')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('button[aria-label="الصفحة التالية"]')!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.page()).toBe(2);
    expect(el.querySelector('.ams-pager__summary')!.textContent).toBe('عرض 21–40 من 45');
  });
});
