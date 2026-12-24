import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AmsPager, PAGER_FIT, PageChange, SIZE_TYPING_DELAY_MS, pagerItems } from './pager';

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

  describe('with a typed size (a report)', () => {
    @Component({
      imports: [AmsPager],
      template: `
        <ams-pager [page]="page()" [pageSize]="size()" [totalCount]="total()" [maxSize]="max()" [fitSize]="fit()" [fitting]="fitting()"
          (pageChanged)="onChange($event)" />
      `,
    })
    class RowsHost {
      readonly page = signal(1);
      readonly picked = signal(0);
      readonly fit = signal(11);
      readonly max = signal(500);
      readonly total = signal(248);
      readonly fitting = () => this.picked() === 0;
      readonly size = () => this.picked() || this.fit();
      readonly changes: PageChange[] = [];
      onChange(e: PageChange): void {
        this.changes.push(e);
        this.page.set(e.page);
        this.picked.set(e.pageSize);
      }
    }
    const open = (init?: (h: RowsHost) => void) => {
      const fixture = TestBed.createComponent(RowsHost);
      init?.(fixture.componentInstance);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      const line = () => el.querySelector('[role="status"]')!.textContent!.trim();
      return { fixture, el, host: fixture.componentInstance, line };
    };

    it('says which rows show out of how many, also when one page holds them all', () => {
      const { fixture, host, line } = open();
      expect(line()).toBe('يظهر 1 إلى 11 من 248');
      host.page.set(23);
      fixture.detectChanges();
      expect(line()).toBe('يظهر 243 إلى 248 من 248');
      host.page.set(1);
      host.total.set(3);
      fixture.detectChanges();
      expect(line()).toBe('يظهر 1 إلى 3 من 3');
    });

    const picks = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('[role="group"] button')];
    const pressed = (el: HTMLElement) => picks(el).filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent!.trim());

    it('«حسب الشاشة» is on at first with its number; a quick pick replaces it from page 1, and it can be chosen again', () => {
      const { fixture, el, host } = open((h) => h.page.set(4));
      const group = el.querySelector('[role="group"]')!;
      expect(el.querySelector(`#${group.getAttribute('aria-labelledby')}`)!.textContent).toBe('صفوف الصفحة');
      expect(picks(el).map((b) => b.textContent!.trim())).toEqual(['حسب الشاشة (11)', '20', '100', '500']);
      expect(pressed(el)).toEqual(['حسب الشاشة (11)']);
      picks(el)[2].click();
      fixture.detectChanges();
      expect(host.changes.at(-1)).toEqual({ page: 1, pageSize: 100 });
      expect(pressed(el)).toEqual(['100']);
      picks(el)[0].click();
      fixture.detectChanges();
      expect(host.changes.at(-1)).toEqual({ page: 1, pageSize: PAGER_FIT });
      host.fit.set(7);
      fixture.detectChanges();
      expect(pressed(el)).toEqual(['حسب الشاشة (7)']);
    });

    describe('the typed number', () => {
      beforeEach(() => void vi.useFakeTimers());
      afterEach(() => void vi.useRealTimers());
      const typing = (init?: (h: RowsHost) => void) => {
        const view = open(init);
        const box = view.el.querySelector<HTMLInputElement>('input[aria-label="اكتب عدد صفوف الصفحة"]')!;
        const type = (text: string) => {
          box.value = text;
          box.dispatchEvent(new Event('input'));
        };
        const wait = () => {
          vi.advanceTimersByTime(SIZE_TYPING_DELAY_MS);
          view.fixture.detectChanges();
        };
        return { ...view, box, type, wait };
      };

      it('sets the page size once the typing stops, from page 1; clearing the box returns to «حسب الشاشة»', () => {
        const { host, el, box, type, wait } = typing((h) => h.page.set(4));
        expect(box.value).toBe('');
        type('3');
        type('35');
        expect(host.changes).toEqual([]);
        wait();
        expect(host.changes).toEqual([{ page: 1, pageSize: 35 }]);
        expect(pressed(el)).toEqual([]);
        expect(box.value).toBe('35');
        type('');
        wait();
        expect(host.changes.at(-1)).toEqual({ page: 1, pageSize: PAGER_FIT });
        expect(pressed(el)).toEqual(['حسب الشاشة (11)']);
      });

      it('leaving the box applies it at once; over the most it becomes the most, under 1 it is «حسب الشاشة»', () => {
        const { host, fixture, box, type } = typing((h) => h.max.set(200));
        const leave = (text: string) => {
          type(text);
          box.dispatchEvent(new Event('change'));
          fixture.detectChanges();
          return [host.changes.at(-1)?.pageSize, box.value];
        };
        expect(leave('900')).toEqual([200, '200']);
        expect(leave('201')).toEqual([200, '200']);
        expect(leave('0')).toEqual([PAGER_FIT, '']);
        vi.advanceTimersByTime(SIZE_TYPING_DELAY_MS);
        expect(host.changes.length).toBe(2);
      });

      it('a quick pick right after typing wins', () => {
        const { host, el, type, wait } = typing();
        type('35');
        picks(el)[1].click();
        wait();
        expect(host.changes).toEqual([{ page: 1, pageSize: 20 }]);
      });
    });

    it('«السابق» and «التالي» move one page and are disabled at the ends', () => {
      const { fixture, el, host } = open((h) => h.total.set(25));
      const step = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;
      const state = () => {
        fixture.detectChanges();
        return [step('السابق').disabled, el.querySelector('.ams-pager__of')!.textContent!.trim(), step('التالي').disabled];
      };
      expect(state()).toEqual([true, 'صفحة 1 من 3', false]);
      step('التالي').click();
      expect(host.changes.at(-1)).toEqual({ page: 2, pageSize: PAGER_FIT });
      expect(state()).toEqual([false, 'صفحة 2 من 3', false]);
      step('التالي').click();
      expect(state()).toEqual([false, 'صفحة 3 من 3', true]);
      step('السابق').click();
      expect(state()).toEqual([false, 'صفحة 2 من 3', false]);
    });

    it('the largest pick is the most the list accepts', () => {
      const { el } = open((h) => h.max.set(200));
      expect(picks(el).map((b) => b.textContent!.trim())).toEqual(['حسب الشاشة (11)', '20', '100', '200']);
    });
  });

  it('brings a page past the end back to the last page', () => {
    const { host, fixture } = setup((h) => h.page.set(40));
    fixture.detectChanges();
    expect(host.changes[0]).toEqual({ page: 13, pageSize: 20 });
  });
});
