import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsListFrame, ReadyList } from './list-frame';

@Component({
  imports: [AmsListFrame],
  template: `
    <ams-list-frame
      heading="الأصناف"
      testId="items"
      [searchLabel]="searchLabel()"
      [search]="'عدس'"
      [searchMax]="max()"
      [ownCards]="own()"
      [hasFilters]="true"
      [filtersChosen]="chosen()"
      [lists]="lists()"
      [loading]="loading()"
      [failed]="failed()"
      [rowCount]="rows()"
      errorMessage="تعذّر تحميل الأصناف."
      emptyTitle="لا يوجد صنف بهذا الاسم."
      emptyHint="جرّب جزءًا أقصر منه."
      (searchTyped)="said.push('search ' + $event)"
      (filtersOpened)="said.push('filters')"
      (listPicked)="said.push('list ' + $event)"
      (retried)="said.push('retry')"
      [listsLabel]="'الأقسام'"
      [listsWrap]="true"
      [canShowAll]="narrowed()"
      (allShown)="said.push('all')"
    >
      <p id="figures" listFigures>الأرقام</p>
      @if (summary()) {
        <span listSummary id="summary">{{ summary() }}</span>
      }
      @if (canCreate()) {
        <button listCreate type="button" id="create">صنف جديد</button>
      }
      <p id="rows">الصفوف</p>
      <p id="pager" listPager>الصفحات</p>
    </ams-list-frame>
  `,
})
class Host {
  readonly searchLabel = signal('ابحث عن صنف');
  readonly chosen = signal(0);
  readonly lists = signal<readonly ReadyList[]>([
    { key: 'all', label: 'كل الأصناف', count: 8, on: true },
    { key: 'low', label: 'تحتاج شراء', count: null, on: false },
  ]);
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly rows = signal(3);
  readonly canCreate = signal(true);
  readonly summary = signal('');
  readonly max = signal<number | null>(null);
  readonly own = signal(false);
  readonly narrowed = signal(false);
  readonly said: string[] = [];
}

function setup(init?: (h: Host) => void) {
  const fixture = TestBed.createComponent(Host);
  init?.(fixture.componentInstance);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  return { el, host: fixture.componentInstance, show: () => fixture.detectChanges(), by: (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`) };
}

describe('AmsListFrame', () => {
  it('shows the title, the rows and the pager, and says what the user does', () => {
    const { el, host, by } = setup();
    expect(el.querySelector('h1')!.textContent).toBe('الأصناف');
    expect(el.querySelector('#rows')).not.toBeNull();
    expect(el.querySelector('#pager')).not.toBeNull();
    const search = by('items-search') as HTMLInputElement;
    expect(search.getAttribute('aria-label')).toBe('ابحث عن صنف');
    expect(search.value).toBe('عدس');
    search.value = 'أرز';
    search.dispatchEvent(new Event('input'));
    by('filters-open')!.click();
    by('ready-low')!.click();
    expect(host.said).toEqual(['search أرز', 'filters', 'list low']);
  });

  it('ready lists: the chosen one is pressed; a count not known yet is «—»', () => {
    const { by } = setup();
    expect(by('ready-all')!.getAttribute('aria-pressed')).toBe('true');
    expect(by('ready-all')!.querySelector('.ams-list__n')!.textContent).toBe('8');
    expect(by('ready-low')!.getAttribute('aria-pressed')).toBe('false');
    expect(by('ready-low')!.querySelector('.ams-list__n')!.textContent).toBe('—');
  });

  it('«تصفية» shows how many filters are set, and nothing when none is', () => {
    expect(setup().by('filters-open')!.querySelector('.ams-list__n')).toBeNull();
    expect(setup((h) => h.chosen.set(2)).by('filters-open')!.querySelector('.ams-list__n')!.textContent).toBe('2');
  });

  it('loading: the one loading look with no rows yet; a reload keeps the rows', () => {
    const first = setup((h) => {
      h.loading.set(true);
      h.rows.set(0);
    });
    expect(first.by('loading')!.textContent).toContain('جارٍ التحميل');
    expect(first.el.querySelector('#rows')).toBeNull();
    const again = setup((h) => h.loading.set(true));
    expect(again.by('loading')).toBeNull();
    expect(again.el.querySelector('#rows')).not.toBeNull();
  });

  it('failure: says what failed and always offers a retry', () => {
    const { host, by, el } = setup((h) => {
      h.failed.set(true);
      h.rows.set(0);
    });
    expect(by('items-error')!.textContent).toContain('تعذّر تحميل الأصناف.');
    expect(by('items-error')!.getAttribute('role')).toBe('alert');
    expect(el.querySelector('#rows')).toBeNull();
    by('load-retry')!.click();
    expect(host.said).toEqual(['retry']);
  });

  it('empty: says why and what to do', () => {
    const { by } = setup((h) => h.rows.set(0));
    expect(by('items-none')!.querySelector('strong')!.textContent).toBe('لا يوجد صنف بهذا الاسم.');
    expect(by('items-none')!.querySelector('p')!.textContent).toBe('جرّب جزءًا أقصر منه.');
  });

  it('an empty list that something narrows offers «عرض الكل»', () => {
    const { host, by } = setup((h) => {
      h.rows.set(0);
      h.narrowed.set(true);
    });
    by('items-show-all')!.querySelector('button')!.click();
    expect(host.said).toEqual(['all']);
    expect(setup((h) => h.rows.set(0)).by('items-show-all')).toBeNull();
  });

  it('the figures stand between the title and the search; the lists take their own name', () => {
    const { el } = setup();
    expect(el.querySelector('#figures')!.previousElementSibling!.matches('.ams-list__head')).toBe(true);
    expect(el.querySelector('#figures')!.nextElementSibling!.matches('.ams-list__find')).toBe(true);
    expect(el.querySelector('.ams-list__ready')!.getAttribute('aria-label')).toBe('الأقسام');
  });

  it('one line under the title, and a limit on the search, only when the page gives them', () => {
    const { el, by } = setup((h) => {
      h.summary.set('صنفان ينقصهما شيء.');
      h.max.set(100);
    });
    expect(el.querySelector('.ams-list__summary #summary')!.textContent).toBe('صنفان ينقصهما شيء.');
    expect(by('items-search')!.getAttribute('maxlength')).toBe('100');
    const bare = setup();
    expect(bare.el.querySelector('.ams-list__summary')!.matches(':empty')).toBe(true);
    expect(bare.by('items-search')!.hasAttribute('maxlength')).toBe(false);
  });

  it('one card: rows, a failure, an empty list and rows again on the same page, the pager always there', () => {
    const { el, host, by, show } = setup();
    const seen = (): boolean[] => [
      !!el.querySelector('ams-card #rows'),
      !!by('items-error'),
      !!by('items-none'),
      el.querySelectorAll('ams-card #pager').length === 1,
    ];
    expect(seen()).toEqual([true, false, false, true]);
    host.failed.set(true);
    show();
    expect(seen()).toEqual([false, true, false, true]);
    host.failed.set(false);
    host.rows.set(0);
    show();
    expect(seen()).toEqual([false, false, true, true]);
    host.rows.set(3);
    show();
    expect(seen()).toEqual([true, false, false, true]);
    expect(el.querySelectorAll('#rows').length).toBe(1);
  });

  it('own cards: no card and no row fitting around the rows; what stays under them is after them', () => {
    const { el } = setup((h) => h.own.set(true));
    expect(el.querySelector('.ams-list__cards #rows')).not.toBeNull();
    expect(el.querySelector('ams-card')).toBeNull();
    expect(el.querySelector('[amsFitRows]')).toBeNull();
    expect(el.querySelector('.ams-list__cards')!.nextElementSibling!.id).toBe('pager');
    const framed = setup();
    expect(framed.el.querySelector('ams-card #rows')).not.toBeNull();
    expect(framed.el.querySelector('ams-card #pager')).not.toBeNull();
    expect(framed.el.querySelector('[amsFitRows]')).not.toBeNull();
  });

  it('own cards: the one loading look until the first rows, then the page\'s cards; a reload keeps them', () => {
    const { el, host, by, show } = setup((h) => {
      h.own.set(true);
      h.loading.set(true);
      h.rows.set(0);
    });
    expect(by('loading')).not.toBeNull();
    expect(el.querySelector('#rows')).toBeNull();
    expect(el.querySelector('#pager')).not.toBeNull();
    host.loading.set(false);
    host.rows.set(3);
    show();
    expect(by('loading')).toBeNull();
    expect(el.querySelectorAll('#rows, #pager').length).toBe(2);
    host.loading.set(true);
    show();
    expect(el.querySelector('.ams-list__cards')!.getAttribute('aria-busy')).toBe('true');
    expect(el.querySelector('#rows')).not.toBeNull();
  });

  it('the parts a list does not use are not there', () => {
    const { el, by } = setup((h) => {
      h.searchLabel.set('');
      h.lists.set([]);
      h.canCreate.set(false);
    });
    expect(by('items-search')).toBeNull();
    expect(el.querySelector('.ams-list__ready')).toBeNull();
    // Nothing in it, not even a space: on a phone `:empty` keeps the bottom bar away.
    expect(el.querySelector('.ams-list__create')!.matches(':empty')).toBe(true);
  });
});
