import { Component, TemplateRef, computed, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GETS_A_PDF, onDevice, PRINTS_ITSELF } from '@util/apple-device.fixture';
import type { PrintedReport } from '@util/printed-report';
import { AMS_PRINT_REPORT } from './report-print';
import { AmsReportShell, ReportExportInfo, ReportStatus } from './report-shell';
import { readAllRows } from './read-all-rows';
import { ReadAllRows, ReportFilterEditorCtx, ReportQueryState, ReportViewModel } from './report-view-model';

const NONE = { accountId: '', from: '', to: '', warehouseId: '', sponsorId: '', name: '', low: '' };

/** A hand-built `ReportQueryState`: a choice is applied at once, a typed value on `flush()`; every default is empty. */
function fakeQuery(initial: Record<string, string>) {
  const applied = signal<Record<string, string>>({ ...NONE, ...initial });
  const typed = signal<Record<string, string>>({});
  const pages: unknown[] = [];
  const sort = signal<{ table: number; key: string; descending: boolean } | null>(null);
  const query = {
    sort,
    sortBy: (table: number, key: string) =>
      sort.update((s) => ({ table, key, descending: s?.table === table && s.key === key && !s.descending })),
    sortKeys: signal<readonly string[] | null>(null),
    /** The sort in the address, which may come after the one pressed. */
    sent: signal<Readonly<Record<string, string>>>({}),
    wireSort: () => query.sent(),
    applied,
    values: computed(() => ({ ...applied(), ...typed() })),
    setParams: computed(() => Object.entries(applied()).filter(([, v]) => !!v).map(([p]) => p)),
    page: signal(1),
    pageSize: signal(50),
    fitting: signal(false),
    fitSize: signal<number | null>(null),
    maxPageSize: signal(500),
    fits: [] as number[],
    fit: (rows: number) => {
      query.fits.push(rows);
      query.fitSize.set(rows);
      if (query.fitting()) query.pageSize.set(rows);
    },
    set: (p: string, v: string | null) => applied.update((a) => ({ ...a, [p]: v ?? '' })),
    type: (p: string, v: string | null) => typed.update((e) => ({ ...e, [p]: v ?? '' })),
    flush: () => {
      applied.update((a) => ({ ...a, ...typed() }));
      typed.set({});
    },
    reset: () => applied.set(NONE),
    changePage: (e: unknown) => void pages.push(e),
    link: () => 'https://example.test/reports?f.fundId=',
    pages,
  };
  return query satisfies ReportQueryState;
}

const OPTIONS = [
  { value: '', label: 'كل المخازن' },
  { value: 'w1', label: 'المخزن الرئيسي' },
];

function vm(over: Partial<ReportViewModel> = {}): ReportViewModel {
  return {
    key: 'fund',
    title: 'كشف الصندوق',
    description: 'وصف التقرير.',
    filters: [
      { param: 'from', label: 'من تاريخ', required: false, kind: 'date', display: (v) => v },
      { param: 'to', label: 'إلى تاريخ', required: false, kind: 'date', display: (v) => v },
      { param: 'accountId', label: 'الحساب', required: true, kind: 'select', options: [{ value: '', label: 'اختر الحساب' }, { value: 'a1', label: 'الخزينة' }], display: (v) => (v === 'a1' ? 'الخزينة' : '—') },
      { param: 'warehouseId', label: 'المخزن', required: false, kind: 'select', options: OPTIONS, display: (v) => OPTIONS.find((o) => o.value === v)?.label ?? '—' },
      { param: 'name', label: 'اسم الصنف', required: false, kind: 'text', display: (v) => v },
      { param: 'low', label: 'تحت الحد فقط', required: false, kind: 'checkbox', display: () => 'نعم' },
      { param: 'sponsorId', label: 'الكافل', required: false, kind: 'custom', display: (v) => v || 'كل الكفلاء' },
      { param: 'hidden', label: 'مخفي', required: false, kind: 'text', visible: false, display: (v) => v },
    ],
    metrics: [{ label: 'رصيد أول الفترة', value: '100.00' }],
    tables: [
      { title: 'الأول', columns: [{ key: 'item', label: 'البند' }, { key: 'amount', label: 'المبلغ', numeric: true }], rows: [{ item: 'أ', amount: '1' }, { item: 'أ', amount: '1' }], footer: { item: 'الإجمالي', amount: '2' } },
      { title: 'الثاني', columns: [{ key: 'item', label: 'البند' }], rows: [], empty: 'لا شيء.' },
    ],
    notes: ['ملاحظة'],
    totalCount: 120,
    ...over,
  };
}

const COLUMNS = [{ key: 'item', label: 'البند' }];
const rows = (n: number, prefix = 'صف') => Array.from({ length: n }, (_, i) => ({ item: `${prefix} ${i + 1}` }));

@Component({
  imports: [AmsReportShell],
  template: `
    <ams-report-shell
      [vm]="model()"
      [query]="query"
      [status]="status()"
      moduleId="finance"
      moduleLabel="الحسابات"
      icon="wallet"
      [canExport]="true"
      [readAll]="readAll()"
      (exportCsv)="exports = exports + 1"
      (exportXlsx)="xlsx = $event"
    />
    <ng-template #editor let-value let-set="set"><button type="button" class="custom-editor" (click)="set('s9')">{{ value || 'none' }}</button></ng-template>
  `,
})
class Host {
  readonly model = signal(vm());
  readonly status = signal<ReportStatus>('ready');
  readonly readAll = signal<ReadAllRows | null>(null);
  query = fakeQuery({ accountId: 'a1', from: '2026-10-01', to: '2026-10-22' });
  exports = 0;
  xlsx: ReportExportInfo | null = null;
  readonly editor = viewChild.required<TemplateRef<ReportFilterEditorCtx>>('editor');
}

describe('ams-report-shell (UIA-R)', () => {
  let print: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
  });
  afterEach(() => {
    print.mockRestore();
    document.body.innerHTML = '';
    TestBed.resetTestingModule();
  });

  const setup = (init?: (h: Host) => void) => {
    const fixture = TestBed.createComponent(Host);
    init?.(fixture.componentInstance);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const render = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const field = (param: string) => el.querySelector<HTMLElement>(`[data-filter="${param}"]`)!;
    const control = (param: string) => field(param).querySelector<HTMLInputElement & HTMLSelectElement>('input, select')!;
    const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text);
    const enter = (param: string, value: string, event: 'input' | 'change') => {
      control(param).value = value;
      control(param).dispatchEvent(new Event(event, { bubbles: true }));
    };
    const bodyRows = () => [...el.querySelectorAll('tbody tr')].map((r) => r.textContent!.trim());
    return { fixture, el, host: fixture.componentInstance, render, field, control, button, enter, bodyRows };
  };

  it('renders one h2 title, the breadcrumb, actions, metrics, titled tables with a footer, notes and the pager', () => {
    const { el } = setup();
    expect([...el.querySelectorAll('h2')].map((h) => h.textContent)).toContain('كشف الصندوق');
    expect(el.querySelector('h1')).toBeNull();
    expect([...el.querySelectorAll('.rshell__crumbs li')].map((l) => l.textContent!.trim())).toEqual(['التقارير', 'الحسابات', 'كشف الصندوق']);
    expect(el.querySelector('[data-testid="report-csv"]')).not.toBeNull();
    expect(el.querySelector('[data-report-view="fund"]')).not.toBeNull();
    expect(el.querySelectorAll('ams-metric').length).toBe(1);
    expect([...el.querySelectorAll('.ams-table-group__title')].map((t) => t.textContent)).toEqual(['الأول', 'الثاني']);
    expect(el.querySelector('tfoot')!.textContent).toContain('الإجمالي');
    // two identical rows still render (row ids are positions, not content)
    expect(el.querySelectorAll('tbody tr').length).toBe(2);
    expect(el.textContent).toContain('لا شيء.');
    expect(el.querySelector('[data-testid="report-summary"]')!.textContent).toBe('ملاحظة');
    expect(el.querySelector('[data-testid="list-pager"]')).not.toBeNull();
  });

  describe('sections', () => {
    const amounts = (title: string, values: readonly number[]) => ({
      title,
      columns: [{ key: 'name', label: 'الاسم' }, { key: 'n', label: 'العدد' }],
      rows: values.map((n) => ({ name: `${title} ${n}`, n })),
      sortValue: (row: unknown, key: string) => (row as Record<string, string | number>)[key],
      empty: `لا ${title}.`,
    });
    const sections = [
      { key: 'made', title: 'المنتج', metrics: [{ label: 'أُنتج', value: '40', detail: 'من 50' }], tables: [amounts('أيام', [3, 1, 2]), amounts('حالات', [2, 1])] },
      { key: 'late', title: 'المتأخر', notes: ['حتى اليوم'], tables: [amounts('بنود', [9, 8])] },
    ];
    const open = () => setup((h) => h.model.set(vm({ tables: [], metrics: undefined, notes: undefined, totalCount: undefined, sections })));
    const section = (el: HTMLElement, key: string) => el.querySelector<HTMLElement>(`[data-report-section="${key}"]`)!;
    const names = (el: HTMLElement) => [...el.querySelectorAll('tbody tr')].map((r) => r.querySelector('td, th')!.textContent!.trim());

    it('come one after another, each under its own title with its figures, notes and tables, all inside what is printed', () => {
      const { el } = open();
      expect([...el.querySelectorAll('ams-print-page [data-report-section]')].map((s) => s.querySelector('h3')!.textContent)).toEqual(['المنتج', 'المتأخر']);
      const made = section(el, 'made');
      expect(document.getElementById(made.getAttribute('aria-labelledby')!)!.textContent).toBe('المنتج');
      expect(made.querySelector('ams-metric')!.textContent).toContain('من 50');
      expect([...made.querySelectorAll('.ams-table-group__title')].map((t) => [t.textContent, t.getAttribute('aria-level')])).toEqual([['أيام', '4'], ['حالات', '4']]);
      expect(section(el, 'late').textContent).toContain('حتى اليوم');
    });

    it('a title sorts its own table and no other, and the address counts the tables of the whole report', async () => {
      const { el, host, render } = open();
      const press = async (key: string, table: number) => {
        [...section(el, key).querySelectorAll('ams-table')][table].querySelectorAll<HTMLElement>('th .ams-sort')[1].click();
        await render();
      };
      await press('made', 1);
      expect(host.query.sort()).toEqual({ table: 1, key: 'n', descending: false });
      expect(names(section(el, 'made'))).toEqual(['أيام 3', 'أيام 1', 'أيام 2', 'حالات 1', 'حالات 2']);
      await press('late', 0);
      expect(host.query.sort()).toEqual({ table: 2, key: 'n', descending: false });
      expect(names(section(el, 'late'))).toEqual(['بنود 8', 'بنود 9']);
      expect(names(section(el, 'made'))).toEqual(['أيام 3', 'أيام 1', 'أيام 2', 'حالات 2', 'حالات 1']);
    });

    it('with nothing in any table it still shows its figures, and each table says it is empty', () => {
      const empty = [{ ...sections[0], tables: [amounts('أيام', [])] }];
      const { el } = setup((h) => h.model.set(vm({ tables: [], totalCount: undefined, sections: empty })));
      expect(el.querySelector('[data-testid="report-no-match"]')).toBeNull();
      expect(section(el, 'made').textContent).toContain('40');
      expect(section(el, 'made').textContent).toContain('لا أيام.');
    });
  });

  it('a table may lead to another report, on screen and not on paper', () => {
    const table = { title: 'الدفعات', columns: COLUMNS, rows: rows(1) };
    const { el } = setup((h) =>
      h.model.set(vm({ tables: [table], sections: [{ key: 's', title: 'قسم', tables: [{ ...table, link: { label: 'كل الدفعات', path: '/reports', query: { m: 'kitchen', r: 'expiry' } } }] }] })),
    );
    const links = [...el.querySelectorAll<HTMLAnchorElement>('.ams-table-group__link a')];
    expect(links.map((a) => [a.textContent!.trim(), a.getAttribute('href')])).toEqual([['كل الدفعات', '/reports?m=kitchen&r=expiry']]);
    expect(links[0].closest('[data-report-section]')).not.toBeNull();
    expect(links[0].closest('.no-print')).not.toBeNull();
  });

  it('a document number is written from left to right, whether it opens its record or not', () => {
    const cell = (row: unknown, key: string) => ({ text: 'PO_7', ltr: true, open: key === 'a' ? () => undefined : undefined });
    const { el } = setup((h) => h.model.set(vm({ tables: [{ columns: [{ key: 'a', label: 'الأمر' }, { key: 'b', label: 'البند' }], rows: [{}], cell }] })));
    const cells = [...el.querySelectorAll('tbody [dir="ltr"]')];
    expect(cells.map((c) => [c.tagName, c.textContent])).toEqual([['BUTTON', 'PO_7'], ['SPAN', 'PO_7']]);
  });

  it('shows every visible filter in a labelled row, required first, each control tied to its own label', () => {
    const { el, field } = setup();
    const row = el.querySelector('[data-testid="report-filters"]')!;
    expect(row.getAttribute('aria-label')).toBe('تصفية التقرير');
    expect([...row.querySelectorAll('[data-filter]')].map((f) => f.getAttribute('data-filter'))).toEqual([
      'accountId', 'from', 'to', 'warehouseId', 'name', 'low', 'sponsorId',
    ]);
    for (const [param, label] of [['accountId', 'الحساب'], ['from', 'من تاريخ'], ['to', 'إلى تاريخ'], ['name', 'اسم الصنف'], ['low', 'تحت الحد فقط']]) {
      const control = field(param).querySelector<HTMLInputElement>('input, select')!;
      expect([...control.labels!].map((l) => l.textContent!.trim()), param).toEqual([label]);
    }
    // the app's own date field, never the browser's
    expect(field('from').querySelector('input[data-date="date"]')).not.toBeNull();
    expect(el.querySelector('input[type="date"]')).toBeNull();
  });

  it('a report with no filters has no filter row', () => {
    const { el } = setup((h) => h.model.set(vm({ filters: [] })));
    expect(el.querySelector('[data-testid="report-filters"]')).toBeNull();
  });

  it('a choice, a date and a tick apply at once', () => {
    const { host, enter, control } = setup();
    enter('warehouseId', 'w1', 'change');
    enter('from', '01/09/2026', 'input');
    control('low').click();
    expect(host.query.applied()).toMatchObject({ warehouseId: 'w1', from: '2026-09-01', low: 'true' });
    control('low').click();
    expect(host.query.applied()['low']).toBe('');
  });

  it('typed text waits, and leaving the field applies it', () => {
    const { host, enter, control } = setup();
    enter('name', 'عدس', 'input');
    expect(host.query.values()['name']).toBe('عدس');
    expect(host.query.applied()['name']).toBe('');
    control('name').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(host.query.applied()['name']).toBe('عدس');
  });

  it('a date being retyped does not empty the filter at the first key', () => {
    const { host, enter } = setup();
    enter('from', '01/10/202', 'input');
    expect(host.query.applied()['from']).toBe('2026-10-01');
    enter('from', '01/10/2025', 'input');
    expect(host.query.applied()['from']).toBe('2025-10-01');
  });

  it('a date never applies as empty while it holds unfinished or invalid text, wherever focus goes', () => {
    const { host, enter, field, control, fixture } = setup();
    for (const text of ['01/10/202', '01/1', '31/02/2026']) {
      enter('from', text, 'input');
      fixture.detectChanges();
      expect(host.query.values()['from'], text).toBe('2026-10-01');
      control('from').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: field('from').querySelector('button') }));
      control('from').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      fixture.detectChanges();
      expect(host.query.applied()['from'], text).toBe('2026-10-01');
      expect(control('from').value).toBe(text);
      expect(field('from').querySelector('.ams-fgroup__error')).not.toBeNull();
    }
  });

  it('a date really emptied applies as empty, also after unfinished text', () => {
    const { host, enter } = setup();
    enter('from', '', 'input');
    expect(host.query.applied()['from']).toBe('');
    enter('to', '22/10/202', 'input');
    expect(host.query.applied()['to']).toBe('2026-10-22');
    enter('to', '', 'input');
    expect(host.query.applied()['to']).toBe('');
  });

  it('«مسح التصفية» clears a date\'s invalid text and its error, though its value does not change', async () => {
    const { host, render, enter, field, control, button } = setup((h) => {
      h.query = fakeQuery({ warehouseId: 'w1' });
      h.model.set(vm({ filters: vm().filters.filter((f) => f.kind !== 'select' || f.param === 'warehouseId') }));
    });
    enter('from', '31/02/2026', 'input');
    await render();
    expect(field('from').querySelector('.ams-fgroup__error')).not.toBeNull();
    button('مسح التصفية')!.click();
    await render();
    expect(host.query.applied()).toEqual(NONE);
    expect(control('from').value).toBe('');
    expect(field('from').querySelector('.ams-fgroup__error')).toBeNull();
    expect(document.activeElement).toBe(control('from'));
  });

  it('a date\'s unfinished text does not follow to another report with the same filter', async () => {
    const { host, render, enter, control } = setup();
    enter('from', '01/1', 'input');
    host.model.set(vm({ key: 'other' }));
    await render();
    expect(control('from').value).toBe('01/10/2026');
  });

  it('a missing required choice is asked for in place of the table, with the filters still there', () => {
    const { el, control } = setup((h) => {
      h.query = fakeQuery({});
      h.status.set('idle');
    });
    expect(el.querySelector('[data-testid="report-missing"]')!.textContent).toContain('اختر الحساب لعرض التقرير.');
    expect(el.querySelector('[data-report-view]')).toBeNull();
    expect(control('accountId')).not.toBeNull();
  });

  it('«مسح التصفية» shows only when a filter is set, clears them all and moves focus to the first field', async () => {
    const { host, render, button, control, enter } = setup((h) => (h.query = fakeQuery({})));
    expect(button('مسح التصفية')).toBeUndefined();
    enter('warehouseId', 'w1', 'change');
    await render();
    button('مسح التصفية')!.click();
    await render();
    expect(host.query.applied()).toEqual(NONE);
    expect(button('مسح التصفية')).toBeUndefined();
    expect(document.activeElement).toBe(control('accountId'));
  });

  it('no row matching the filters: one message in place of the tables, with a way out; metrics and notes stay', async () => {
    const empty = vm({ totalCount: 0, tables: vm().tables.map((t) => ({ ...t, rows: [] })) });
    const { el, host, render } = setup((h) => h.model.set(empty));
    const message = el.querySelector('[data-testid="report-no-match"]')!;
    expect(message.textContent).toContain('لا توجد نتائج بهذه التصفية');
    expect(message.textContent).toContain('غيّر الاختيارات أو امسحها.');
    expect(el.querySelector('[role="status"]')!.textContent).toContain('لا توجد نتائج بهذه التصفية');
    expect(message.querySelector('ams-empty')!.textContent).toContain('غيّر الاختيارات أو امسحها.');
    expect(el.querySelector('ams-table-group')).toBeNull();
    expect(el.querySelectorAll('ams-metric').length).toBe(1);
    expect(el.querySelector('[data-testid="report-summary"]')).not.toBeNull();
    message.querySelector('button')!.click();
    await render();
    expect(host.query.applied()).toEqual(NONE);
  });

  it('no rows with nothing set keeps each table\'s own empty text', () => {
    const { el } = setup((h) => {
      h.query = fakeQuery({});
      h.model.set(vm({ filters: [], totalCount: 0, tables: [{ columns: COLUMNS, rows: [], empty: 'لا شيء.' }] }));
    });
    expect(el.querySelector('[data-testid="report-no-match"]')).toBeNull();
    expect(el.textContent).toContain('لا شيء.');
    expect(el.querySelector('[role="status"]')!.textContent).toBe('');
  });

  it('a custom filter renders the screen-owned editor with the value and a setter', async () => {
    const { el, host, render } = setup();
    host.model.set(vm({ filters: vm().filters.map((f) => (f.kind === 'custom' ? { ...f, editor: host.editor() } : f)) }));
    await render();
    const editor = el.querySelector('[data-filter="sponsorId"] .custom-editor') as HTMLButtonElement;
    expect(editor.textContent).toBe('none');
    editor.click();
    await render();
    expect(host.query.applied()['sponsorId']).toBe('s9');
    expect(editor.textContent).toBe('s9');
  });

  it('«تصدير Excel» is the one main button', () => {
    const { el } = setup();
    expect([...el.querySelectorAll('.ams-btn--primary')].map((b) => b.textContent!.trim())).toEqual(['تصدير Excel']);
  });

  it('the Latin in both export buttons is isolated', () => {
    const { el } = setup();
    expect([...el.querySelectorAll('.rshell__actions bdi[dir="ltr"]')].map((b) => b.textContent)).toEqual(['CSV', 'Excel']);
  });

  it('the phone button says how many filters are set', () => {
    const { el } = setup();
    const opener = el.querySelector('[data-testid="phone-filters-open"]')!;
    expect(opener.textContent!.replace(/\s+/g, ' ').trim()).toBe('تصفية 3');
    // the way to clear them is in the sheet
    expect(el.querySelector('.ams-pf__body [data-testid="report-clear"]')).not.toBeNull();
  });

  it('copies the link with a toast and emits the exports with the applied filters', async () => {
    const write = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    const { host, button } = setup();
    button('نسخ الرابط')!.click();
    await Promise.resolve();
    expect(write).toHaveBeenCalledWith(host.query.link());
    button('تصدير CSV')!.click();
    expect(host.exports).toBe(1);
    button('تصدير Excel')!.click();
    expect(host.xlsx?.title).toBe(host.model().title);
    expect(host.xlsx?.meta).toContainEqual({ key: 'الحساب', value: 'الخزينة' });
  });

  it('shows the error state, and loading while not ready', async () => {
    const { el, host, render } = setup();
    host.status.set('loading');
    await render();
    expect(el.textContent).toContain('جارٍ التحميل…');
    host.status.set('error');
    await render();
    expect(el.textContent).toContain('حدث خطأ أثناء تحميل التقرير.');
  });

  describe('the footer', () => {
    const footer = (el: HTMLElement) => el.querySelector<HTMLElement>('[data-testid="list-pager"]');
    const fitting = (h: Host) => h.query.fitting.set(true);
    const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    let height: number;
    beforeEach(() => (height = window.innerHeight));
    afterEach(() => (window.innerHeight = height));

    it('a paged report shows the rows on screen, «حسب الشاشة» with the number the window holds, and the picks up to its maximum', async () => {
      const { el, host, render } = setup((h) => {
        fitting(h);
        h.query.maxPageSize.set(200);
      });
      await render();
      const rowsHeld = host.query.fits[0];
      expect(rowsHeld).toBeGreaterThanOrEqual(5);
      expect(footer(el)!.querySelector('[role="status"]')!.textContent).toBe(`يظهر 1 إلى ${rowsHeld} من 120`);
      expect([...footer(el)!.querySelectorAll('[role="group"] button')].map((b) => b.textContent!.trim())).toEqual([`حسب الشاشة (${rowsHeld})`, '20', '100', '200']);
    });

    it('another window height changes the number; a message that moves the rows on screen does not', async () => {
      const { el, host, render } = setup(fitting);
      await render();
      const first = host.query.fits.length;
      const resize = async () => {
        window.dispatchEvent(new Event('resize'));
        await frame();
        await render();
      };
      const top = vi.spyOn(el.querySelector('.rshell__body')!, 'getBoundingClientRect').mockReturnValue({ top: 120 } as DOMRect);
      await resize();
      expect(host.query.fits.length).toBe(first);
      top.mockRestore();
      window.innerHeight = height + 560;
      await resize();
      expect(host.query.fits.length).toBe(first + 1);
      expect(host.query.fits.at(-1)).toBe(host.query.fits[0] + 10);
      expect(footer(el)!.textContent).toContain(`حسب الشاشة (${host.query.fits.at(-1)})`);
    });

    it('leaves room for the metrics of a report that has them, before they load', async () => {
      const measure = async (hasMetrics: boolean) => {
        const { host, render, fixture } = setup((h) => {
          h.status.set('loading');
          h.model.set(vm({ hasMetrics, metrics: [], totalCount: 0 }));
        });
        await render();
        fixture.destroy();
        return host.query.fits[0];
      };
      expect(await measure(true)).toBeLessThan(await measure(false));
    });

    it('stays, with the focus in it, while another page of the same report loads, and goes with another filter', async () => {
      const { el, host, render, button } = setup();
      const next = button('التالي')!;
      next.focus();
      host.status.set('loading');
      host.model.update((m) => ({ ...m, totalCount: 0 }));
      await render();
      expect(document.activeElement).toBe(next);
      expect(footer(el)!.textContent).toContain('من 120');
      host.query.set('warehouseId', 'w1');
      await render();
      expect(footer(el)).toBeNull();
    });

    it('a report that does not page shows every row and no footer', () => {
      const { el, bodyRows } = setup((h) => h.model.set(vm({ totalCount: undefined, tables: [{ columns: COLUMNS, rows: rows(130) }] })));
      expect(bodyRows().length).toBe(130);
      expect(footer(el)).toBeNull();
    });
  });

  describe('the order of the rows', () => {
    const AMOUNTS = [{ name: 'زيت', amount: '1,000.00', n: 1000 }, { name: 'أرز', amount: '90.00', n: 90 }, { name: 'سكر', amount: '-5.00', n: -5 }];
    const table = {
      columns: [{ key: 'name', label: 'الصنف' }, { key: 'amount', label: 'المبلغ', numeric: true }],
      rows: AMOUNTS,
      sortValue: (r: unknown, key: string) => (key === 'amount' ? (r as { n: number }).n : (r as { name: string }).name),
      footer: { name: 'الإجمالي', amount: '1,085.00' },
    };
    const names = (el: HTMLElement) => [...el.querySelectorAll('tbody td:first-child')].map((c) => c.textContent!.trim());
    const title = (el: HTMLElement, label: string) => [...el.querySelectorAll('th')].find((h) => h.textContent!.includes(label))!;

    it('a title pressed puts every row in its order, numbers as numbers, with the totals last', async () => {
      const { el, render } = setup((h) => h.model.set(vm({ totalCount: undefined, tables: [table] })));
      expect(names(el)).toEqual(['زيت', 'أرز', 'سكر']);
      expect([...el.querySelectorAll('th')].map((h) => h.getAttribute('aria-sort'))).toEqual(['none', 'none']);
      title(el, 'المبلغ').querySelector('button')!.click();
      await render();
      expect(names(el)).toEqual(['سكر', 'أرز', 'زيت']);
      expect(title(el, 'المبلغ').getAttribute('aria-sort')).toBe('ascending');
      title(el, 'المبلغ').querySelector('button')!.click();
      await render();
      expect(names(el)).toEqual(['زيت', 'أرز', 'سكر']);
      expect(title(el, 'المبلغ').getAttribute('aria-sort')).toBe('descending');
      expect(el.querySelector('tfoot')!.textContent).toContain('الإجمالي');
    });

    it('is one table\'s own: the other tables keep theirs, and a column it has not got orders nothing', async () => {
      const { el, host, render } = setup((h) => h.model.set(vm({ totalCount: undefined, tables: [table, table] })));
      host.query.sort.set({ table: 1, key: 'name', descending: false });
      await render();
      expect(names(el)).toEqual(['زيت', 'أرز', 'سكر', 'أرز', 'زيت', 'سكر']);
      host.query.sort.set({ table: 0, key: 'gone', descending: false });
      await render();
      expect(names(el).slice(0, 3)).toEqual(['زيت', 'أرز', 'سكر']);
      expect(el.querySelector('[aria-sort="ascending"]')).toBeNull();
    });

    it('a paged report has plain titles, whatever the address says: only a page of its rows is here', async () => {
      const { el, host, render } = setup((h) => h.model.set(vm({ totalCount: 120, tables: [table] })));
      host.query.sort.set({ table: 0, key: 'name', descending: false });
      await render();
      expect(names(el)).toEqual(['زيت', 'أرز', 'سكر']);
      expect(el.querySelector('th .ams-sort, th[aria-sort]')).toBeNull();
    });

    describe('of a paged report the server sorts', () => {
      /** The server sorts by the name only; the rows come in an order of its own. */
      const served = (over: Partial<ReportViewModel> = {}) =>
        setup((h) => {
          h.query.sortKeys.set(['name']);
          h.model.set(vm({ totalCount: 120, tables: [table], ...over }));
        });
      const marks = (el: HTMLElement) => [...el.querySelectorAll('th')].map((h) => `${h.textContent!.trim()} ${h.getAttribute('aria-sort')}`);

      it('the titles it sorts by show ↕, then ↑, then ↓; the others stay plain and the rows stay as they came', async () => {
        const { el, render } = served();
        expect(marks(el)).toEqual(['الصنف↕ none', 'المبلغ null']);
        expect(title(el, 'المبلغ').querySelector('.ams-sort')).toBeNull();
        title(el, 'الصنف').querySelector('button')!.click();
        await render();
        expect(marks(el)).toEqual(['الصنف↑ ascending', 'المبلغ null']);
        expect(names(el)).toEqual(['زيت', 'أرز', 'سكر']);
        title(el, 'الصنف').querySelector('button')!.click();
        await render();
        expect(marks(el)).toEqual(['الصنف↓ descending', 'المبلغ null']);
        expect(names(el)).toEqual(['زيت', 'أرز', 'سكر']);
      });

      it('needs nothing to order by in the browser, and a column it does not sort by is not marked', async () => {
        const { el, host, render } = served({ tables: [{ ...table, sortValue: undefined }] });
        expect(marks(el)).toEqual(['الصنف↕ none', 'المبلغ null']);
        host.query.sort.set({ table: 0, key: 'amount', descending: false });
        await render();
        expect(marks(el)).toEqual(['الصنف↕ none', 'المبلغ null']);
      });

      it('only its first table sorts: the server is asked for one order', () => {
        const { el } = served({ tables: [table, table] });
        expect(marks(el)).toEqual(['الصنف↕ none', 'المبلغ null', 'الصنف null', 'المبلغ null']);
      });

      it('cards show the server\'s order', async () => {
        const real = window.matchMedia;
        window.matchMedia = ((q: string) => ({ matches: q.includes('1080'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
        try {
          const { el, host, render } = served();
          host.query.sort.set({ table: 0, key: 'name', descending: false });
          await render();
          expect([...el.querySelectorAll('.ams-table-card__field:first-child .ams-table-card__value')].map((c) => c.textContent!.trim())).toEqual(['زيت', 'أرز', 'سكر', 'الإجمالي']);
        } finally {
          window.matchMedia = real;
        }
      });

      it('while the new order loads the footer stays, and the focus comes back to the title pressed', async () => {
        const { el, host, render } = served();
        const pressed = title(el, 'الصنف').querySelector('button')!;
        pressed.focus();
        pressed.click();
        host.status.set('loading');
        host.model.update((m) => ({ ...m, totalCount: 0 }));
        await render();
        expect(el.querySelector('[data-testid="list-pager"]')!.textContent).toContain('من 120');
        expect(el.querySelector('th')).toBeNull();
        host.model.update((m) => ({ ...m, totalCount: 120 }));
        host.status.set('ready');
        await render();
        expect(document.activeElement).toBe(title(el, 'الصنف').querySelector('button'));
      });

      it('the focus is left where the user moved it meanwhile', async () => {
        const { el, host, render, control } = served();
        title(el, 'الصنف').querySelector('button')!.click();
        host.status.set('loading');
        await render();
        control('name').focus();
        host.status.set('ready');
        await render();
        expect(document.activeElement).toBe(control('name'));
      });
    });

    it('a table that gives nothing to order by keeps plain titles', () => {
      const { el } = setup((h) => h.model.set(vm({ totalCount: undefined })));
      expect(el.querySelector('th .ams-sort, th[aria-sort]')).toBeNull();
    });

    it('cards have no titles to press, so their rows are not sorted', async () => {
      const real = window.matchMedia;
      window.matchMedia = ((q: string) => ({ matches: q.includes('1080'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
      try {
        const { el, host, render } = setup((h) => h.model.set(vm({ totalCount: undefined, tables: [table] })));
        host.query.sort.set({ table: 0, key: 'name', descending: false });
        await render();
        expect([...el.querySelectorAll('.ams-table-card__field:first-child .ams-table-card__value')].map((c) => c.textContent!.trim())).toEqual(['زيت', 'أرز', 'سكر', 'الإجمالي']);
      } finally {
        window.matchMedia = real;
      }
    });
  });

  describe('a cell', () => {
    const opened: string[] = [];
    const show = () =>
      setup((h) =>
        h.model.set(
          vm({
            tables: [
              {
                columns: [{ key: 'name', label: 'المستند' }, { key: 'state', label: 'الحالة' }],
                rows: ['A-1', 'A-2'],
                cell: (row, key) => {
                  if (key === 'state') return { text: 'منفذ', tone: 'success' };
                  return { text: `إذن ${row}`, code: String(row), open: row === 'A-1' ? () => opened.push(String(row)) : undefined };
                },
              },
            ],
          }),
        ),
      );

    it('has the name first with its code under it, left to right', () => {
      const cell = show().el.querySelector('tbody td')!;
      expect([...cell.querySelectorAll('.ams-name > *')].map((x) => x.textContent!.trim())).toEqual(['إذن A-1', 'A-1']);
      expect(cell.querySelector('bdi')!.getAttribute('dir')).toBe('ltr');
    });

    it('the name opens the record; one with nothing to open is plain text', () => {
      const [first, second] = show().el.querySelectorAll('tbody tr');
      first.querySelector('button')!.click();
      expect(opened).toEqual(['A-1']);
      expect(second.querySelector('button')).toBeNull();
      expect(second.textContent).toContain('إذن A-2');
    });

    it('a status is a coloured pill with its words', () => {
      const pill = show().el.querySelector('tbody td:nth-child(2) ams-pill')!;
      expect(pill.textContent!.trim()).toBe('منفذ');
      expect(pill.querySelector('[class*="success"]') ?? pill.matches('[class*="success"]')).toBeTruthy();
    });
  });

  describe('readAllRows', () => {
    const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'عام');
    const table = { columns: COLUMNS, rows: rows(1), empty: 'لا شيء.' };

    it('joins every page into the table on screen, then waits for what the rows need', async () => {
      const ready = vi.fn(() => Promise.resolve());
      const all = rows(230);
      const read = readAllRows(
        () => ({ table, firstPage: 0, fetchPage: (page, size) => Promise.resolve({ items: all.slice(page * size, (page + 1) * size), totalCount: 230 }), ready }),
        messageOf,
      );
      expect(await read(() => true)).toEqual({ tables: [{ ...table, rows: all }], loaded: 230, total: 230 });
      expect(ready).toHaveBeenCalledExactlyOnceWith(all);
    });

    it('a failure, of a page or of what the rows need, gives its message', async () => {
      const fail = () => Promise.reject(new Error('مشغول'));
      const fetchPage = () => Promise.resolve({ items: rows(1), totalCount: 1 });
      expect(await readAllRows(() => ({ table, firstPage: 0, fetchPage: fail }), messageOf)(() => true)).toEqual({ error: 'مشغول' });
      expect(await readAllRows(() => ({ table, firstPage: 0, fetchPage, ready: fail }), messageOf)(() => true)).toEqual({ error: 'مشغول' });
      expect(await readAllRows(() => null, messageOf)(() => true)).toEqual({ error: 'عام' });
    });
  });

  describe('«طباعة»', () => {
    const sub = (el: HTMLElement) => el.querySelector('.ams-print__sub')!.textContent!;
    /** 3 rows on screen of 5; `answer` ends the reading. */
    const paged = () => {
      let answer!: (r: Awaited<ReturnType<ReadAllRows>>) => void;
      let progress!: (loaded: number, total: number) => boolean;
      const view = setup((h) => {
        h.model.set(vm({ totalCount: 5, tables: [{ columns: COLUMNS, rows: rows(3) }] }));
        h.query.pageSize.set(3);
        h.readAll.set((p) => {
          progress = p;
          return new Promise((r) => (answer = r));
        });
      });
      return {
        ...view,
        progress: (loaded: number) => progress(loaded, 5),
        finish: async (r: Awaited<ReturnType<ReadAllRows>>) => {
          answer(r);
          await Promise.resolve();
          await view.render();
        },
      };
    };
    const whole = { tables: [{ columns: COLUMNS, rows: rows(5) }], loaded: 5, total: 5 };

    it('is on paper as a report: the letterhead has its lines and no logo', () => {
      const { el } = setup();
      expect(el.querySelectorAll('.ams-print__side').length).toBe(2);
      expect(el.querySelector('.ams-print__head img')).toBeNull();
    });

    it('prints what is on screen when that is the whole report, with the filters and the time and no page', async () => {
      const { el, render, button } = setup((h) => h.model.set(vm({ totalCount: 2 })));
      button('طباعة')!.click();
      await render();
      expect(print).toHaveBeenCalledTimes(1);
      expect(sub(el)).toContain('الحساب: الخزينة');
      expect(sub(el)).toContain('طُبع في');
      expect(sub(el)).not.toContain('صفحة');
    });

    it('reads every row first, prints them all, then returns to the page', async () => {
      const { el, render, button, progress, finish, bodyRows } = paged();
      expect(sub(el)).toContain('صفحة 1 من 2');
      let onPaper: string[] = [];
      print.mockImplementation(() => void (onPaper = bodyRows()));
      button('طباعة')!.click();
      expect(progress(3)).toBe(true);
      await render();
      expect(button('طباعة')!.disabled).toBe(true);
      expect(el.querySelector('[data-testid="report-print-progress"]')!.textContent).toContain('3 / 5');
      expect(print).not.toHaveBeenCalled();
      await finish(whole);
      expect(onPaper).toEqual(['صف 1', 'صف 2', 'صف 3', 'صف 4', 'صف 5']);
      expect(sub(el)).not.toContain('صفحة');
      window.dispatchEvent(new Event('afterprint'));
      await render();
      expect(bodyRows().length).toBe(3);
      expect(button('طباعة')!.disabled).toBe(false);
    });

    it('a failed reading shows the server\'s message and prints nothing', async () => {
      const { el, button, finish } = paged();
      button('طباعة')!.click();
      await finish({ error: 'الخدمة غير متاحة الآن.' });
      expect(el.querySelector('[data-testid="report-print-error"]')!.textContent).toBe('الخدمة غير متاحة الآن.');
      expect(button('طباعة')!.disabled).toBe(false);
      expect(print).not.toHaveBeenCalled();
    });

    it('a reading that stopped early says so and prints nothing', async () => {
      const { el, button, finish } = paged();
      button('طباعة')!.click();
      await finish({ ...whole, loaded: 4 });
      expect(el.querySelector('[data-testid="report-print-error"]')!.textContent).toContain('قُرئ 4 صف من 5');
      expect(print).not.toHaveBeenCalled();
    });

    it('a filter or a report changed meanwhile stops the reading and prints nothing', async () => {
      for (const change of [(h: Host) => h.query.set('warehouseId', 'w1'), (h: Host) => h.model.set({ ...h.model(), key: 'other' })]) {
        const { host, render, button, progress, finish, bodyRows, fixture } = paged();
        button('طباعة')!.click();
        change(host);
        await render();
        expect(progress(3)).toBe(false);
        expect(button('طباعة')!.disabled).toBe(false);
        await finish(whole);
        expect(bodyRows().length).toBe(3);
        expect(print).not.toHaveBeenCalled();
        fixture.destroy();
      }
    });

    it('another order meanwhile stops the reading and prints nothing, pressed or only now in the address', async () => {
      for (const change of [(h: Host) => h.query.sortBy(0, 'item'), (h: Host) => h.query.sent.set({ sort: 'item' })]) {
        const { host, render, button, progress, finish, bodyRows, fixture } = paged();
        host.query.sortKeys.set(['item']);
        button('طباعة')!.click();
        change(host);
        await render();
        expect(progress(3)).toBe(false);
        expect(button('طباعة')!.disabled).toBe(false);
        await finish(whole);
        expect(bodyRows().length).toBe(3);
        expect(print).not.toHaveBeenCalled();
        fixture.destroy();
      }
    });

    it('prints the rows the server sorted in the order they were read', async () => {
      const { host, button, finish, bodyRows } = paged();
      host.query.sortKeys.set(['item']);
      host.query.sort.set({ table: 0, key: 'item', descending: false });
      let onPaper: string[] = [];
      print.mockImplementation(() => void (onPaper = bodyRows()));
      button('طباعة')!.click();
      const sortValue = (row: unknown) => (row as { item: string }).item;
      await finish({ ...whole, tables: [{ columns: COLUMNS, rows: rows(5).reverse(), sortValue }] });
      expect(onPaper).toEqual(['صف 5', 'صف 4', 'صف 3', 'صف 2', 'صف 1']);
    });

    it('another page chosen meanwhile cancels it: no progress again, nothing printed', async () => {
      const { el, host, render, button, progress, finish, bodyRows } = paged();
      host.model.update((m) => ({ ...m, totalCount: 50 }));
      await render();
      button('طباعة')!.click();
      await render();
      button('التالي')!.click();
      expect(host.query.pages.length).toBe(1);
      expect(progress(3)).toBe(false);
      await render();
      expect(el.querySelector('[data-testid="report-print-progress"]')).toBeNull();
      await finish(whole);
      expect(bodyRows().length).toBe(3);
      expect(print).not.toHaveBeenCalled();
    });

    it('leaving the page while it reads prints nothing', async () => {
      const { button, progress, fixture } = paged();
      button('طباعة')!.click();
      fixture.destroy();
      expect(progress(3)).toBe(false);
      expect(print).not.toHaveBeenCalled();
    });

    describe('on a device that gets a PDF', () => {
      let device: ReturnType<typeof onDevice> | undefined;
      let sent: PrintedReport[];
      /** Whether the last file is still wanted. */
      let wanted: () => boolean;
      /** Ends the making of the file, with what was refused. */
      let made: (refused: string | null) => void;
      beforeEach(() => {
        sent = [];
        const send = (report: PrintedReport, still: () => boolean) => {
          sent.push(report);
          wanted = still;
          return new Promise<string | null>((done) => (made = done));
        };
        TestBed.overrideProvider(AMS_PRINT_REPORT, { useValue: send });
      });
      afterEach(() => {
        device?.restore();
        vi.unstubAllGlobals();
      });

      it.each(GETS_A_PDF)('%s, from the home screen %s: sends what the paper shows, and the browser prints nothing', async (name, fromHomeScreen) => {
        device = onDevice(name, { fromHomeScreen });
        const { el, button, render } = setup();
        button('طباعة')!.click();
        await render();
        expect(sent).toEqual([{
          title: 'كشف الصندوق',
          fileName: 'كشف الصندوق',
          meta: [{ key: 'من تاريخ', value: '2026-10-01' }, { key: 'إلى تاريخ', value: '2026-10-22' }, { key: 'الحساب', value: 'الخزينة' }, { key: 'صفحة', value: '1 من 3' }],
          metrics: [{ label: 'رصيد أول الفترة', value: '100.00', detail: null }],
          notes: ['ملاحظة'],
          tables: [
            { title: 'الأول', columns: ['البند', 'المبلغ'], rows: [['أ', '1'], ['أ', '1']], footer: ['الإجمالي', '2'], empty: 'لا توجد بيانات مطابقة.' },
            { title: 'الثاني', columns: ['البند'], rows: [], footer: null, empty: 'لا شيء.' },
          ],
          sections: [],
        }]);
        expect(print).not.toHaveBeenCalled();
        expect(sub(el)).not.toContain('طُبع في');
      });

      it.each(PRINTS_ITSELF)('%s, from the home screen %s: the browser prints, and nothing is sent', async (name, fromHomeScreen) => {
        device = onDevice(name, { fromHomeScreen });
        const { button, render } = setup();
        button('طباعة')!.click();
        await render();
        expect(print).toHaveBeenCalledTimes(1);
        expect(sent).toEqual([]);
      });

      it('a paged report is read first and sent whole, with no page; the page stays as it is, and the button is busy until the file is there', async () => {
        device = onDevice('iPhone');
        const { el, render, button, progress, finish, bodyRows } = paged();
        button('طباعة')!.click();
        expect(progress(3)).toBe(true);
        await render();
        expect(el.querySelector('[data-testid="report-print-progress"]')!.textContent).toContain('3 / 5');
        expect(sent).toEqual([]);
        await finish(whole);
        expect(sent.map((r) => r.tables[0].rows)).toEqual([[['صف 1'], ['صف 2'], ['صف 3'], ['صف 4'], ['صف 5']]]);
        expect(sent[0].meta.map((m) => m.key)).toEqual(['من تاريخ', 'إلى تاريخ', 'الحساب']);
        expect(bodyRows()).toEqual(['صف 1', 'صف 2', 'صف 3']);
        expect(button('طباعة')!.getAttribute('aria-busy')).toBe('true');
        button('طباعة')!.click();
        expect(sent.length).toBe(1);
        expect(wanted()).toBe(true);
        made(null);
        await render();
        expect(button('طباعة')!.getAttribute('aria-busy')).toBeNull();
        expect(el.querySelector('[data-testid="report-print-error"]')).toBeNull();
        expect(print).not.toHaveBeenCalled();
      });

      it('what the server refuses is said where a failed reading is, and it can be pressed again', async () => {
        device = onDevice('iPhone');
        const { el, render, button } = setup();
        button('طباعة')!.click();
        made('التقرير أكبر من أن يُطبع.');
        await render();
        expect(el.querySelector('[data-testid="report-print-error"]')!.textContent).toBe('التقرير أكبر من أن يُطبع.');
        button('طباعة')!.click();
        await render();
        expect(el.querySelector('[data-testid="report-print-error"]')).toBeNull();
        expect(sent.length).toBe(2);
      });

      it('a reading that failed or stopped early says so, and nothing is sent', async () => {
        device = onDevice('iPhone');
        const { el, button, finish } = paged();
        const said = () => el.querySelector('[data-testid="report-print-error"]')!.textContent;
        button('طباعة')!.click();
        await finish({ error: 'الخدمة غير متاحة الآن.' });
        expect(said()).toBe('الخدمة غير متاحة الآن.');
        button('طباعة')!.click();
        await finish({ ...whole, loaded: 4 });
        expect(said()).toContain('قُرئ 4 صف من 5');
        expect(sent).toEqual([]);
      });

      it.each<[string, (h: Host, next: () => void) => void]>([
        ['filter', (h) => h.query.set('warehouseId', 'w1')],
        ['report', (h) => h.model.set({ ...h.model(), key: 'other' })],
        ['order', (h) => h.query.sent.set({ sort: 'item' })],
        ['page from the pager', (_, next) => next()],
        ['page with the browser’s «back»', (h) => h.query.page.set(2)],
      ])('another %s: nothing is sent while it is read, and the file is dropped while it is made', async (_, change) => {
        device = onDevice('iPhone');
        const read = paged();
        read.button('طباعة')!.click();
        change(read.host, () => read.button('التالي')!.click());
        await read.render();
        await read.finish(whole);
        expect(sent).toEqual([]);
        expect(read.button('طباعة')!.disabled).toBe(false);
        read.fixture.destroy();

        const { host, button, render, el } = setup();
        button('طباعة')!.click();
        await render();
        expect(wanted()).toBe(true);
        change(host, () => button('التالي')!.click());
        await render();
        expect(wanted()).toBe(false);
        made('متأخر');
        await render();
        expect(el.querySelector('[data-testid="report-print-error"]')).toBeNull();
        expect(button('طباعة')!.getAttribute('aria-busy')).toBeNull();
      });

      it('back at a filter that was left while its rows were read or its file was made: the button is free', async () => {
        device = onDevice('iPhone');
        const read = paged();
        read.button('طباعة')!.click();
        read.host.query.set('warehouseId', 'w1');
        await read.finish(whole);
        read.host.query.set('warehouseId', '');
        await read.render();
        expect(read.el.querySelector('[data-testid="report-print-progress"]')).toBeNull();
        read.fixture.destroy();

        const { host, button, render } = setup();
        button('طباعة')!.click();
        host.query.set('warehouseId', 'w1');
        await render();
        made(null);
        await render();
        host.query.set('warehouseId', '');
        await render();
        expect(button('طباعة')!.getAttribute('aria-busy')).toBeNull();
      });

      it('a page that was left drops the file', () => {
        device = onDevice('iPhone');
        const { button, fixture } = setup();
        button('طباعة')!.click();
        fixture.destroy();
        expect(wanted()).toBe(false);
      });

      it('a code stands under its name, the rows are in the order on screen, and a column left out there is left out', async () => {
        device = onDevice('iPhone');
        const columns = [{ key: 'name', label: 'الصنف' }, { key: 'n', label: 'العدد', numeric: true }, { key: 'note', label: 'ملاحظة' }];
        const data = [{ name: 'زيت', code: 'OIL-01', n: 9 }, { name: 'أرز', code: null, n: 10 }, { name: 'سكر', code: 'SUG-01', n: 2 }];
        const cell = (row: unknown, key: string) => {
          const r = row as (typeof data)[number];
          return key === 'name' ? { text: r.name, code: r.code, open: () => undefined } : { text: key === 'n' ? `${r.n} كجم` : 'س' };
        };
        const sortValue = (row: unknown, key: string) => (key === 'n' ? (row as { n: number }).n : '');
        const table = { columns, rows: data, cell, sortValue, footer: { name: 'الإجمالي', n: '21 كجم' } };
        const { button, render, el, host } = setup((h) => h.model.set(vm({ totalCount: undefined, tables: [table] })));
        host.query.sort.set({ table: 0, key: 'n', descending: false });
        await render();
        el.querySelector<HTMLElement>('button[aria-label="تخصيص الأعمدة"]')!.click();
        await render();
        el.querySelector<HTMLElement>('.ams-pop__item[aria-label="ملاحظة"]')!.click();
        await render();
        button('طباعة')!.click();
        expect(sent[0].tables).toEqual([
          { title: null, columns: ['الصنف', 'العدد'], rows: [['سكر\nSUG-01', '2 كجم'], ['زيت\nOIL-01', '9 كجم'], ['أرز', '10 كجم']], footer: ['الإجمالي', '21 كجم'], empty: 'لا توجد بيانات مطابقة.' },
        ]);
      });

      it('each section goes with its figures, its notes and its tables in their own order, and with no link', async () => {
        device = onDevice('iPhone');
        const days = (title: string, values: readonly number[]) => ({
          title, columns: [{ key: 'n', label: 'العدد' }], rows: values.map((n) => ({ n })), sortValue: (row: unknown) => (row as { n: number }).n,
          empty: `لا ${title}.`, link: { label: 'كل الدفعات', path: '/reports' },
        });
        const sections = [
          { key: 'made', title: 'المنتج', metrics: [{ label: 'أُنتج', value: '40', detail: 'من 50' }], tables: [days('أيام', [3, 1]), days('حالات', [2, 9, 1])] },
          { key: 'late', title: 'المتأخر', notes: ['حتى اليوم'], tables: [days('بنود', [])] },
        ];
        const { button, host, render } = setup((h) => h.model.set(vm({ tables: [], metrics: undefined, notes: undefined, totalCount: undefined, sections })));
        host.query.sort.set({ table: 1, key: 'n', descending: true });
        await render();
        button('طباعة')!.click();
        const table = (title: string, rowsOf: string[][]) => ({ title, columns: ['العدد'], rows: rowsOf, footer: null, empty: `لا ${title}.` });
        expect(sent[0]).toMatchObject({ metrics: [], notes: [], tables: [] });
        expect(sent[0].sections).toEqual([
          { title: 'المنتج', metrics: [{ label: 'أُنتج', value: '40', detail: 'من 50' }], notes: [], tables: [table('أيام', [['3'], ['1']]), table('حالات', [['9'], ['2'], ['1']])] },
          { title: 'المتأخر', metrics: [], notes: ['حتى اليوم'], tables: [table('بنود', [])] },
        ]);
      });
    });
  });
});
