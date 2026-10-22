import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { AmsPager, PageChange, pagerItems } from './pager';

@Component({
  imports: [AmsPager],
  template: `<ams-pager [page]="page()" [pageSize]="size()" [totalCount]="total()" (pageChanged)="onChange($event)" />`,
})
class Host {
  readonly page = signal(3);
  readonly size = signal(20);
  readonly total = signal(248);
  readonly changes: PageChange[] = [];
  onChange(e: PageChange): void {
    this.changes.push(e);
    this.page.set(e.page);
    this.size.set(e.pageSize);
  }
}

function setup(init?: (h: Host) => void) {
  const fixture = TestBed.createComponent(Host);
  init?.(fixture.componentInstance);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const btn = (label: string) => el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const numbers = () => [...el.querySelectorAll('.ams-pager__pages li')].map((li) => li.textContent!.trim());
  return { fixture, el, host: fixture.componentInstance, btn, numbers };
}

describe('pagerItems', () => {
  it('shows every number up to seven pages', () => {
    expect(pagerItems(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('shows the first, the current ±1 and the last, with gaps', () => {
    expect(pagerItems(7, 13)).toEqual([1, null, 6, 7, 8, null, 13]);
    expect(pagerItems(1, 13)).toEqual([1, 2, null, 13]);
    expect(pagerItems(13, 13)).toEqual([1, null, 12, 13]);
  });

  it('shows a single skipped page instead of a gap', () => {
    expect(pagerItems(4, 13)).toEqual([1, 2, 3, 4, 5, null, 13]);
  });
});

describe('ams-pager', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('renders a labelled nav with the range, the current page and the list-pager hook', () => {
    const { el, numbers } = setup();
    const nav = el.querySelector('nav')!;
    expect(nav.getAttribute('aria-label')).toBe('ترقيم الصفحات');
    expect(nav.getAttribute('data-testid')).toBe('list-pager');
    expect(el.querySelector('.ams-pager__summary')!.textContent).toBe('عرض 41–60 من 248');
    expect(numbers()).toEqual(['1', '2', '3', '4', '…', '13']);
    const current = el.querySelector('[aria-current="page"]')!;
    expect(current.textContent!.trim()).toBe('3');
    expect(el.querySelectorAll('[aria-current]').length).toBe(1);
  });

  it('names every icon button in Arabic and disables the ends', () => {
    const { btn, fixture, host } = setup((h) => h.page.set(1));
    for (const label of ['الصفحة الأولى', 'الصفحة السابقة', 'الصفحة التالية', 'الصفحة الأخيرة']) expect(btn(label)).toBeTruthy();
    expect(btn('الصفحة الأولى').disabled).toBe(true);
    expect(btn('الصفحة السابقة').disabled).toBe(true);
    host.page.set(13);
    fixture.detectChanges();
    expect(btn('الصفحة التالية').disabled).toBe(true);
    expect(btn('الصفحة الأخيرة').disabled).toBe(true);
  });

  it('moves with the buttons and the numbers', () => {
    const { btn, fixture, host, el } = setup();
    btn('الصفحة التالية').click();
    expect(host.changes.at(-1)).toEqual({ page: 4, pageSize: 20 });
    fixture.detectChanges();
    btn('الصفحة الأخيرة').click();
    expect(host.changes.at(-1)).toEqual({ page: 13, pageSize: 20 });
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button[aria-label="الصفحة 1"]')!.click();
    expect(host.changes.at(-1)).toEqual({ page: 1, pageSize: 20 });
  });

  it('clamps «اذهب إلى» to the range and ignores what is not a number', () => {
    const { el, host, fixture } = setup();
    const input = el.querySelector<HTMLInputElement>('.ams-pager__jump input')!;
    input.value = '99';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(host.changes.at(-1)).toEqual({ page: 13, pageSize: 20 });
    fixture.detectChanges();
    const count = host.changes.length;
    input.value = '';
    input.dispatchEvent(new Event('blur'));
    expect(host.changes.length).toBe(count);
    input.value = '-4';
    input.dispatchEvent(new Event('blur'));
    expect(host.changes.at(-1)).toEqual({ page: 1, pageSize: 20 });
  });

  it('a size change goes back to page 1', () => {
    const { el, host } = setup();
    const select = el.querySelector<HTMLSelectElement>('.ams-pager__size select')!;
    select.value = '100';
    select.dispatchEvent(new Event('change'));
    expect(host.changes.at(-1)).toEqual({ page: 1, pageSize: 100 });
  });

  it('hides while every row fits the smallest size, and stays at 60 rows on size 100', () => {
    const small = setup((h) => {
      h.total.set(20);
      h.page.set(1);
    });
    expect(small.el.querySelector('nav')).toBeNull();
    TestBed.resetTestingModule();
    const empty = setup((h) => h.total.set(0));
    expect(empty.el.querySelector('nav')).toBeNull();
    TestBed.resetTestingModule();
    const sixty = setup((h) => {
      h.total.set(60);
      h.size.set(100);
      h.page.set(1);
    });
    expect(sixty.el.querySelector('nav')).not.toBeNull();
    expect(sixty.numbers()).toEqual(['1']);
  });

  it('brings a page past the end back to the last page', () => {
    const { host, fixture } = setup((h) => h.page.set(40));
    fixture.detectChanges();
    expect(host.changes[0]).toEqual({ page: 13, pageSize: 20 });
  });
});
