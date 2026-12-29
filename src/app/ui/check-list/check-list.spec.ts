import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { AmsCheckList, CheckListOption } from './check-list';

const OPTIONS: CheckListOption[] = [
  { value: 'a', label: 'أيتام' },
  { value: 'b', label: 'أرامل' },
  { value: 'c', label: 'مرضى' },
  { value: 'd', label: 'قديم', disabled: true },
];

@Component({
  imports: [AmsCheckList],
  template: `<ams-check-list label="نوع الحالة" [options]="options()" [min]="1" [max]="max()" [first]="first()" [atOnce]="atOnce()" [whole]="whole()" [showErrors]="tried()" [error]="error()" [(value)]="value" />`,
})
class Host {
  readonly options = signal<readonly CheckListOption[]>(OPTIONS);
  readonly max = signal(2);
  readonly first = signal<number | null>(null);
  readonly tried = signal(false);
  readonly atOnce = signal<number | null>(null);
  readonly whole = signal(false);
  readonly error = signal<string | null>(null);
  readonly value = signal<readonly string[]>([]);
}

function setup(initial: readonly string[] = []) {
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.value.set(initial);
  document.body.append(fixture.nativeElement);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const boxes = () => [...el.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  const click = (i: number) => {
    boxes()[i].click();
    fixture.detectChanges();
  };
  return { fixture, el, host: fixture.componentInstance, boxes, click };
}

/** BS-W2 (W-R5): the case-type multi-select — min/max, the Arabic error, keyboard, order kept. */
describe('ams-check-list (BS-W2)', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('is a fieldset named by its legend, of native checkboxes (Tab + Space work natively)', () => {
    const { el, boxes } = setup();
    expect(el.querySelector('fieldset legend')?.textContent).toBe('نوع الحالة');
    expect(boxes().length).toBe(4);
    expect(boxes().every((b) => b.tabIndex === 0 || b.disabled)).toBe(true);
  });

  it('keeps the options order whatever the click order', () => {
    const { host, click } = setup();
    click(1);
    click(0);
    expect(host.value()).toEqual(['a', 'b']);
  });

  it('disables the unchecked boxes at max and frees them below it', () => {
    const { boxes, click } = setup();
    click(0);
    click(1);
    expect(boxes()[2].disabled).toBe(true);
    expect(boxes()[0].disabled).toBe(false);
    click(0);
    expect(boxes()[2].disabled).toBe(false);
  });

  it('an inactive option is disabled unless already held; once unticked it cannot be re-ticked', () => {
    const fresh = setup();
    expect(fresh.boxes()[3].disabled).toBe(true);
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
    const held = setup(['d']);
    expect(held.boxes()[3].disabled).toBe(false);
    expect(held.boxes()[3].checked).toBe(true);
    held.click(3);
    expect(held.host.value()).toEqual([]);
    expect(held.boxes()[3].disabled).toBe(true);
  });

  it('shows the Arabic min error after a submit was tried or the group was touched, and the count hint', () => {
    const { el, host, fixture, click } = setup();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    host.tried.set(true);
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toBe('اختر خيارًا واحدًا على الأقل.');
    click(0);
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector('.ams-checks__hint')?.textContent).toBe('المختار 1 من 2 كحد أقصى');
  });

  it('shows the max error when the model already holds more than max', () => {
    const { el, host, fixture } = setup(['a', 'b', 'c']);
    host.tried.set(true);
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toBe('الحد الأقصى 2.');
  });

  it('an error of the page shows at once, once under the list in place of its own, and is read with it', () => {
    const { el, host, fixture } = setup();
    const alerts = () => [...el.querySelectorAll('[role="alert"]')];
    const describedBy = () => el.querySelector('fieldset')!.getAttribute('aria-describedby')!.split(' ');
    host.error.set('رفض الخادم.');
    fixture.detectChanges();
    expect(alerts().map((e) => e.textContent)).toEqual(['رفض الخادم.']);
    host.tried.set(true);
    fixture.detectChanges();
    const said = alerts();
    expect(said.map((e) => e.textContent)).toEqual(['رفض الخادم.']);
    const after = el.querySelector('.ams-checks__list')!.compareDocumentPosition(said[0]);
    expect(after & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(describedBy()).toContain(said[0].id);
    host.tried.set(false);
    host.error.set(null);
    fixture.detectChanges();
    expect(alerts()).toEqual([]);
    expect(describedBy()).toHaveLength(1);
  });

  it('whole: every option is there with no button for more, and only then does the summary stay in sight', () => {
    const { el, host, fixture, boxes } = setup();
    const checks = el.querySelector('fieldset')!;
    host.first.set(2);
    fixture.detectChanges();
    expect(checks.classList).toContain('ams-checks--open');
    expect(checks.classList).not.toContain('ams-checks--whole');
    host.first.set(null);
    host.whole.set(true);
    host.options.set(Array.from({ length: 40 }, (_, i) => ({ value: `o${i}`, label: `نوع ${i}` })));
    fixture.detectChanges();
    expect(boxes()).toHaveLength(40);
    expect(el.querySelector('button')).toBeNull();
    expect(checks.classList).toContain('ams-checks--open');
    expect(checks.classList).toContain('ams-checks--whole');
    expect(el.querySelectorAll('.ams-checks__chosen')).toHaveLength(1);
  });

  it('a locked option is held and cannot be taken off', () => {
    const { fixture, host, boxes, click } = setup(['e']);
    host.options.set([{ value: 'e', label: 'المقاس', note: 'تستخدمها متغيرات', locked: true }, { value: 'f', label: 'اللون' }]);
    fixture.detectChanges();
    click(1);
    expect(boxes()[0].checked && boxes()[0].disabled).toBe(true);
    expect(host.value()).toEqual(['e', 'f']);
  });

  it('offers a search above 8 options and keeps checked ones visible', () => {
    const { el, host, fixture, click } = setup();
    expect(el.querySelector('input[type="search"]')).toBeNull();
    host.options.set(Array.from({ length: 10 }, (_, i) => ({ value: `o${i}`, label: i === 3 ? 'حالة خاصة' : `نوع ${i}` })));
    host.max.set(10);
    fixture.detectChanges();
    click(0);
    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'خاصة';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const labels = [...el.querySelectorAll('.ams-checks__row span')].map((s) => s.textContent);
    expect(labels).toEqual(['نوع 0', 'حالة خاصة']);
  });

  it('an option can have a second line and a word of warning', () => {
    const { el, host, fixture } = setup();
    host.options.set([{ value: 'a', label: 'عكس حركة', note: 'الحسابات', mark: 'حساسة' }, { value: 'b', label: 'عرض', note: 'الحسابات' }]);
    fixture.detectChanges();
    const rows = [...el.querySelectorAll('.ams-checks__row')];
    expect(rows[0].textContent).toMatch(/عكس حركة\s*الحسابات\s*حساسة/);
    expect(rows[1].textContent).not.toContain('حساسة');
  });

  it('the search reads the second line too', () => {
    const { el, host, fixture } = setup();
    host.options.set(Array.from({ length: 10 }, (_, i) => ({ value: `o${i}`, label: 'كرسي متحرك', note: `AST_00${i}` })));
    fixture.detectChanges();
    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'AST_007';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect([...el.querySelectorAll('.ams-checks__row')].map((r) => r.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['كرسي متحركAST_007']);
  });

  it('a long list can show its first rows only, with the chosen ones, and says how many the search still finds', () => {
    const { el, host, fixture, click } = setup();
    host.max.set(50);
    host.atOnce.set(3);
    host.options.set(Array.from({ length: 10 }, (_, i) => ({ value: `o${i}`, label: `نوع ${i}` })));
    host.value.set(['o8']);
    fixture.detectChanges();
    const labels = () => [...el.querySelectorAll('.ams-checks__row span')].map((s) => s.textContent);
    expect(labels()).toEqual(['نوع 0', 'نوع 1', 'نوع 2', 'نوع 8']);
    expect(el.textContent).toContain('يظهر 4 من 10. ابحث لترى الباقي.');
    click(3);
    expect(labels()).toEqual(['نوع 0', 'نوع 1', 'نوع 2']);
    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'نوع 9';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(labels()).toEqual(['نوع 9']);
    expect(el.textContent).not.toContain('ابحث لترى الباقي');
  });

  it('the search finds an option by one of its numbers', () => {
    const { el, host, fixture } = setup();
    host.options.set(Array.from({ length: 10 }, (_, i) => ({ value: `o${i}`, label: 'كرسي متحرك', codes: [`AST_00${i}`, `SN-${i}`], note: 'جيد' })));
    fixture.detectChanges();
    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'SN-7';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect([...el.querySelectorAll('.ams-checks__row')].map((r) => r.querySelector('bdi')!.textContent)).toEqual(['AST_007']);
  });

  it('the numbers of an option come first in its second line, each read left to right and in one piece', () => {
    const { el, host, fixture } = setup();
    host.options.set([{ value: 'a', label: 'كرسي متحرك', codes: ['AST_000001', 'SN-7'], note: 'جيد' }]);
    fixture.detectChanges();
    const row = el.querySelector('.ams-checks__row')!;
    expect([...row.querySelectorAll('bdi[dir="ltr"]')].map((b) => b.textContent)).toEqual(['AST_000001', 'SN-7']);
    expect(row.textContent!.replace(/\s+/g, ' ').trim()).toBe('كرسي متحركAST_000001 · SN-7 · جيد');
  });

  it('in a window that scrolls it shows the first options, and the rest when they are asked for', () => {
    const { el, host, fixture, boxes } = setup();
    host.first.set(2);
    fixture.detectChanges();
    expect(boxes()).toHaveLength(2);
    const more = el.querySelector<HTMLButtonElement>('button')!;
    expect(more.textContent).toContain('عرض المزيد');
    more.click();
    fixture.detectChanges();
    expect(boxes()).toHaveLength(4);
    expect(el.querySelector('button')).toBeNull();
  });
});
