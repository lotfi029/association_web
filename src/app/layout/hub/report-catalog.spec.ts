import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { CatalogCard, CatalogSection, ReportCatalog } from './report-catalog';

const report = (m: string, id: string, label: string, description: string, group: string | null): CatalogCard => ({
  id,
  label,
  description,
  group,
  path: '/reports',
  query: { m, r: id },
  external: false,
});

const SECTIONS: readonly CatalogSection[] = [
  {
    id: 'inventory',
    label: 'المخزون',
    icon: 'package',
    cards: [
      report('inventory', 'current-stock', 'المخزون الحالي', 'كل دفعة برصيد موجب.', 'الأرصدة والحركة'),
      report('inventory', 'beneficiary-assistance', 'مساعدات أسرة', 'حسب الأصناف.', 'الوارد والمصروف'),
      report('inventory', 'movement', 'حركة المخزون', 'كل حركة على صنف.', 'الأرصدة والحركة'),
    ],
  },
  {
    id: 'kitchen',
    label: 'المطبخ',
    icon: 'chef',
    cards: [
      { id: 'r1-production', label: 'تقرير الإنتاج', description: 'من «أوامر الإنتاج».', group: null, path: '/kitchen/production', query: { tab: 'orders' }, external: true },
    ],
  },
  { id: 'finance', label: 'الحسابات', icon: 'wallet', cards: [] },
];

@Component({ imports: [ReportCatalog], template: `<app-report-catalog [sections]="sections()" [module]="module()" [ready]="ready()" />` })
class Host {
  readonly sections = signal(SECTIONS);
  readonly module = signal<string | null>(null);
  readonly ready = signal(true);
}

@Component({ template: '' })
class Blank {}

const PREFERENCES = '/api/employees/me/preferences';

describe('app-report-catalog', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => TestBed.resetTestingModule());

  const setup = (init?: (host: Host) => void, reportPins: readonly string[] = []) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Blank }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { employeeId: signal('sara') } },
      ],
    });
    const fixture = TestBed.createComponent(Host);
    init?.(fixture.componentInstance);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(PREFERENCES).flush({ menuPins: [], createPins: [], reportPins });
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const texts = (selector: string) => [...el.querySelectorAll(selector)].map((e) => e.textContent!.trim());
    const box = () => el.querySelector<HTMLInputElement>('[data-testid="report-search"]')!;
    return {
      fixture,
      el,
      texts,
      box,
      cards: () => [...el.querySelectorAll('.rcat__card')].map((c) => c.getAttribute('data-report')),
      button: (id: string) => el.querySelector<HTMLAnchorElement>(`[data-side-tab][data-tab-id="${id}"]`),
      /** The module buttons as «name count», the chosen one starred. */
      buttons: () =>
        [...el.querySelectorAll('[data-side-tab]')].map(
          (b) => `${b.querySelector('.rcat__mod-name')!.textContent} ${b.querySelector('.rcat__count')!.textContent}${b.getAttribute('aria-current') ? ' *' : ''}`,
        ),
      status: () => el.querySelector('.rcat__status')!.textContent!.trim(),
      search: (text: string) => {
        box().value = text;
        box().dispatchEvent(new Event('input'));
        fixture.detectChanges();
      },
      /** «المثبّتة» as «name · module», or null while it is hidden. */
      pinned: () => {
        const box = el.querySelector('[data-testid="report-pins"]');
        return box && [...box.querySelectorAll('[data-pinned-report]')].map((c) => `${c.querySelector('strong')!.textContent} · ${c.querySelector('.rcat__desc')!.textContent}`);
      },
      /** Presses the button a person reads as `label`: the last one, in the list, when «المثبّتة» has it too. */
      press: (label: string) => {
        [...el.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.getAttribute('aria-label') === label).at(-1)!.click();
        fixture.detectChanges();
      },
      /** The ids the page sends to be saved, answered as the server does. */
      saved: () => {
        http.expectOne({ method: 'GET', url: PREFERENCES }).flush({ menuPins: [], createPins: [], reportPins });
        const put = http.expectOne({ method: 'PUT', url: `${PREFERENCES}/reportPins` });
        put.flush({ menuPins: [], createPins: [], reportPins: put.request.body.ids });
        reportPins = put.request.body.ids;
        fixture.detectChanges();
        return put.request.body.ids;
      },
      show: (module: string | null) => {
        fixture.componentInstance.module.set(module);
        fixture.detectChanges();
      },
    };
  };

  it('has a button per module with its number of reports, and none for a module with no report', () => {
    const { el, buttons, button } = setup();
    expect(buttons()).toEqual(['المخزون 3 *', 'المطبخ 1']);
    expect(button('kitchen')!.getAttribute('href')).toBe('/reports?m=kitchen');
    expect(el.querySelectorAll('[data-side-tab] ams-icon').length).toBe(2);
  });

  it('shows only the first module, its cards under the group headings', () => {
    const { el, cards, texts } = setup();
    expect([...el.querySelectorAll('[data-section]')].map((s) => s.getAttribute('data-section'))).toEqual(['inventory']);
    expect(texts('h2')).toEqual(['الأرصدة والحركة', 'الوارد والمصروف']);
    expect(cards()).toEqual(['current-stock', 'movement', 'beneficiary-assistance']);
  });

  it('a card is one link to its report, with its name and description; a link to another page says so', () => {
    const { el, show } = setup();
    const card = el.querySelector('[data-report="current-stock"]')!;
    expect(card.tagName).toBe('A');
    expect(card.getAttribute('href')).toBe('/reports?m=inventory&r=current-stock');
    expect(card.textContent).toContain('المخزون الحالي');
    expect(card.textContent).toContain('كل دفعة برصيد موجب.');
    expect(card.textContent).not.toContain('يُفتح من سجله');
    show('kitchen');
    const link = el.querySelector('[data-report="r1-production"]')!;
    expect(link.textContent).toContain('يُفتح من سجله');
    expect(link.getAttribute('href')).toBe('/kitchen/production?tab=orders');
  });

  it('shows the module `m` names, and the first one when that module has no report', () => {
    const { show, cards, buttons } = setup();
    show('kitchen');
    expect(cards()).toEqual(['r1-production']);
    expect(buttons()).toEqual(['المخزون 3', 'المطبخ 1 *']);
    for (const m of ['finance', 'no-such-module']) {
      show(m);
      expect(buttons()).toEqual(['المخزون 3 *', 'المطبخ 1']);
    }
  });

  it('a search covers every module whatever `m` says, under the module names', () => {
    const { show, search, cards, texts, buttons, status } = setup();
    show('kitchen');
    expect(status()).toBe('');
    search('من');
    expect(cards()).toEqual(['r1-production']);
    search('ا');
    expect(texts('h2')).toEqual(['المخزون', 'المطبخ']);
    expect(cards()).toEqual(['current-stock', 'movement', 'beneficiary-assistance', 'r1-production']);
    expect(buttons()).toEqual(['المخزون 3', 'المطبخ 1']);
    expect(status()).toBe('النتائج: 4');
  });

  it('searches names and descriptions with Arabic folding and no «ال», keeping the count per module', () => {
    const { search, cards, buttons } = setup();
    for (const q of ['اصناف', 'الاصناف']) {
      search(q);
      expect(cards()).toEqual(['beneficiary-assistance']);
      expect(buttons()).toEqual(['المخزون 1', 'المطبخ 0']);
    }
    // one word in the name, the other in the description
    search('مساعدات اصناف');
    expect(cards()).toEqual(['beneficiary-assistance']);
  });

  it('highlights the match in the name and in the description, leaving the words as they are', () => {
    const { el, search, texts } = setup();
    search('حركه');
    expect(texts('mark')).toEqual(['حركة', 'حركة']);
    expect(el.querySelector('.rcat__name')!.textContent).toBe('حركة المخزون');
    expect(el.querySelector('.rcat__desc')!.textContent).toBe('كل حركة على صنف.');
  });

  it('spaces alone are not a search', () => {
    const { search, buttons, status, texts } = setup();
    search('   ');
    expect(buttons()).toEqual(['المخزون 3 *', 'المطبخ 1']);
    expect(status()).toBe('');
    expect(texts('mark')).toEqual([]);
  });

  it('no match: says so, and «مسح البحث» clears the search and returns to its box', () => {
    const { fixture, el, search, cards, box, status } = setup();
    document.body.appendChild(fixture.nativeElement);
    search('لا يوجد شيء كهذا');
    expect(cards()).toEqual([]);
    expect(status()).toBe('النتائج: 0');
    const empty = el.querySelector('ams-empty')!;
    expect(empty.textContent).toContain('لا يوجد تقرير بهذا الاسم');
    expect(empty.textContent).toContain('جرّب جزءًا أقصر من الاسم.');
    const clear = empty.querySelector('button')!;
    expect(clear.textContent!.trim()).toBe('مسح البحث');
    clear.click();
    fixture.detectChanges();
    expect(box().value).toBe('');
    expect(document.activeElement).toBe(box());
    expect(cards()).toEqual(['current-stock', 'movement', 'beneficiary-assistance']);
  });

  it('a module button clears the search, also the one already in the address', async () => {
    const { fixture, show, search, button, box, buttons } = setup();
    await TestBed.inject(Router).navigateByUrl('/reports?m=inventory');
    show('inventory');
    search('انتاج');
    button('inventory')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(box().value).toBe('');
    expect(buttons()).toEqual(['المخزون 3 *', 'المطبخ 1']);
  });

  it('opening a module button in a new tab leaves the search as it is', () => {
    const { fixture, search, button, box } = setup();
    // jsdom has no new tab to open; the listener runs after the component's own and stops its «not implemented» notice.
    fixture.nativeElement.addEventListener('click', (e: Event) => e.preventDefault());
    search('انتاج');
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
      button('kitchen')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
      fixture.detectChanges();
      expect(box().value).toBe('انتاج');
    }
  });

  it('shows the loading state, not a first module that would jump, until every registry is in', () => {
    const { fixture, el, buttons, cards } = setup((h) => h.ready.set(false));
    expect(el.querySelector('ams-loading')).not.toBeNull();
    expect(buttons()).toEqual([]);
    expect(cards()).toEqual([]);
    const live = el.querySelector('.rcat__status[role="status"]');
    expect(live).not.toBeNull();
    fixture.componentInstance.ready.set(true);
    fixture.detectChanges();
    expect(el.querySelector('ams-loading')).toBeNull();
    expect(buttons().length).toBe(2);
    // the same live region, so a screen reader hears the first result count
    expect(el.querySelector('.rcat__status')).toBe(live);
  });

  it('the pin button of a card puts its report in «المثبّتة» with its module, and takes it out again', () => {
    const { el, pinned, press, saved } = setup();
    expect(pinned()).toBeNull();
    press('تثبيت حركة المخزون');
    expect(pinned()).toEqual(['حركة المخزون · المخزون']);
    expect(el.querySelector('[data-pinned-report]')!.getAttribute('href')).toBe('/reports?m=inventory&r=movement');
    expect(saved()).toEqual(['inventory:movement']);
    press('إلغاء تثبيت حركة المخزون');
    expect(pinned()).toBeNull();
    expect(saved()).toEqual([]);
  });

  it('every card has its pin button, in the module view and in search results; a report pinned from a result shows after the search', () => {
    const { el, search, cards, pinned, press, saved } = setup();
    const buttons = () => [...el.querySelectorAll('[data-testid="report-list"] ams-pin-button button')].map((b) => b.getAttribute('aria-label'));
    expect(buttons()).toEqual(['تثبيت المخزون الحالي', 'تثبيت حركة المخزون', 'تثبيت مساعدات أسرة']);
    search('الانتاج');
    expect(cards()).toEqual(['r1-production']);
    expect(buttons()).toEqual(['تثبيت تقرير الإنتاج']);
    press('تثبيت تقرير الإنتاج');
    expect(saved()).toEqual(['kitchen:r1-production']);
    expect(buttons()).toEqual(['إلغاء تثبيت تقرير الإنتاج']);
    expect(pinned()).toBeNull();
    search('');
    expect(pinned()).toEqual(['تقرير الإنتاج · المطبخ']);
  });

  it('pins saved from another device are there, above the module buttons and whatever module is chosen, and hide during a search', () => {
    const { el, show, search, pinned } = setup(undefined, ['kitchen:r1-production', 'inventory:movement']);
    const both = ['تقرير الإنتاج · المطبخ', 'حركة المخزون · المخزون'];
    expect(pinned()).toEqual(both);
    const box = el.querySelector('[data-testid="report-pins"]')!;
    expect(box.querySelector('h2')!.textContent).toBe('المثبّتة');
    expect(box.compareDocumentPosition(el.querySelector('.rcat__mods')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    show('kitchen');
    expect(pinned()).toEqual(both);
    search('حركة');
    expect(pinned()).toBeNull();
    search('   ');
    expect(pinned()).toEqual(both);
  });

  it('a pinned report the person may not run is not shown, stays saved, and is back with the access', () => {
    const { fixture, pinned, press, saved } = setup(undefined, ['finance:register', 'inventory:movement']);
    expect(pinned()).toEqual(['حركة المخزون · المخزون']);
    press('تثبيت المخزون الحالي');
    expect(saved()).toEqual(['finance:register', 'inventory:movement', 'inventory:current-stock']);
    fixture.componentInstance.sections.set([
      ...SECTIONS.slice(0, 2),
      { ...SECTIONS[2], cards: [report('finance', 'register', 'سجل الحركات', 'كل حركة مالية.', null)] },
    ]);
    fixture.detectChanges();
    expect(pinned()).toEqual(['سجل الحركات · الحسابات', 'حركة المخزون · المخزون', 'المخزون الحالي · المخزون']);
  });

  it('two modules may each pin a report with the same key', () => {
    const { pinned, press, saved } = setup((h) =>
      h.sections.set([
        { ...SECTIONS[0], cards: [report('inventory', 'returns', 'مرتجع المخزن', '', null)] },
        { ...SECTIONS[1], cards: [report('kitchen', 'returns', 'مرتجع المطبخ', '', null)] },
      ]),
    );
    press('تثبيت مرتجع المخزن');
    expect(saved()).toEqual(['inventory:returns']);
    expect(pinned()).toEqual(['مرتجع المخزن · المخزون']);
  });

  it('unpinning inside «المثبّتة» leaves the focus on the next pin, and after the last one on the search', () => {
    const { fixture, el, box, saved } = setup(undefined, ['inventory:movement', 'kitchen:r1-production']);
    document.body.appendChild(fixture.nativeElement);
    const unpinFirst = () => {
      const button = el.querySelector<HTMLButtonElement>('[data-testid="report-pins"] button')!;
      button.focus();
      button.click();
      fixture.detectChanges();
      saved();
    };
    unpinFirst();
    expect(document.activeElement!.getAttribute('aria-label')).toBe('إلغاء تثبيت تقرير الإنتاج');
    unpinFirst();
    expect(document.activeElement).toBe(box());
  });
});
