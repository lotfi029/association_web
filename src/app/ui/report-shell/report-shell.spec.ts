import { Component, TemplateRef, computed, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AmsReportShell, ReportExportInfo, ReportStatus } from './report-shell';
import { ReportFilterEditorCtx, ReportQueryState, ReportViewModel } from './report-view-model';

/** A hand-built `ReportQueryState`: `applied` is the URL, edits stay pending until `apply()`. */
function fakeQuery(initial: Record<string, string>): ReportQueryState & { readonly applies: { n: number }; readonly pages: unknown[] } {
  const applied = signal<Record<string, string>>(initial);
  const edits = signal<Record<string, string>>({});
  const applies = { n: 0 };
  const pages: unknown[] = [];
  return {
    applied,
    values: computed(() => ({ ...applied(), ...edits() })),
    dirty: computed(() => Object.entries(edits()).some(([k, v]) => (applied()[k] ?? '') !== v)),
    page: signal(1),
    pageSize: signal(50),
    set: (p, v) => edits.update((e) => ({ ...e, [p]: v ?? '' })),
    apply: () => {
      applies.n++;
      applied.update((a) => ({ ...a, ...edits() }));
      edits.set({});
    },
    clear: (p) => applied.update((a) => ({ ...a, [p]: '' })),
    changePage: (e) => pages.push(e),
    applies,
    pages,
  };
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
      { param: 'accountId', label: 'الحساب', required: true, kind: 'select', options: [{ value: '', label: 'اختر الحساب' }, { value: 'a1', label: 'الخزينة' }], display: (v) => (v === 'a1' ? 'الخزينة' : '—') },
      { param: 'from', label: 'من تاريخ', required: false, kind: 'date', display: (v) => v },
      { param: 'to', label: 'إلى تاريخ', required: false, kind: 'date', display: (v) => v },
      { param: 'warehouseId', label: 'المخزن', required: false, kind: 'select', options: OPTIONS, display: (v) => OPTIONS.find((o) => o.value === v)?.label ?? '—' },
      { param: 'sponsorId', label: 'الكافل', required: false, kind: 'custom', display: (v) => v || 'كل الكفلاء' },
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
      (exportCsv)="exports = exports + 1"
      (exportXlsx)="xlsx = $event"
    />
    <ng-template #editor let-value let-set="set"><button type="button" class="custom-editor" (click)="set('s9')">{{ value || 'none' }}</button></ng-template>
  `,
})
class Host {
  readonly model = signal(vm());
  readonly status = signal<ReportStatus>('ready');
  query = fakeQuery({ accountId: 'a1', from: '2026-10-01', to: '2026-10-22', warehouseId: '', sponsorId: '' });
  exports = 0;
  xlsx: ReportExportInfo | null = null;
  readonly editor = viewChild.required<TemplateRef<ReportFilterEditorCtx>>('editor');
}

describe('ams-report-shell (UIA-R)', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => {
    document.body.innerHTML = '';
    TestBed.resetTestingModule();
  });

  const setup = (init?: (h: Host) => void) => {
    const fixture = TestBed.createComponent(Host);
    init?.(fixture.componentInstance);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const render = () => fixture.detectChanges();
    const chips = () => [...el.querySelectorAll('[data-chip]')].map((c) => c.getAttribute('data-chip'));
    return { fixture, el, host: fixture.componentInstance, render, chips };
  };

  it('renders one h2 title, the breadcrumb, actions, metrics, titled tables with a footer, notes and the pager', () => {
    const { el } = setup();
    expect(el.querySelectorAll('h2').length).toBe(1);
    expect(el.querySelector('h2')!.textContent).toBe('كشف الصندوق');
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

  it('shows the required chip first, a من/إلى pair as one «الفترة» chip, and hides unset optional ones', () => {
    const { chips, el } = setup();
    expect(chips()).toEqual(['accountId', 'from']);
    expect(el.querySelector('[data-chip="accountId"]')!.classList).toContain('rchip--required');
    expect(el.querySelector('[data-chip="from"]')!.textContent).toContain('من 2026-10-01 إلى 2026-10-22');
  });

  it('keeps an edit pending («تغييرات غير مطبّقة») until «تطبيق»', () => {
    const { el, host, render } = setup();
    (el.querySelector('[data-chip="from"] .rchip__main') as HTMLButtonElement).click();
    render();
    expect(el.querySelector('[data-editor="from"] ams-date-range')).not.toBeNull();
    host.query.set('from', '2026-09-01');
    render();
    expect(el.querySelector('[data-testid="report-dirty"]')!.textContent).toBe('تغييرات غير مطبّقة');
    const apply = el.querySelector('[data-testid="report-apply"]')!.closest('button')!;
    expect(apply.disabled).toBe(false);
    apply.click();
    render();
    expect(host.query.applies.n).toBe(1);
    expect(el.querySelector('[data-testid="report-dirty"]')).toBeNull();
  });

  it('a missing required filter: nothing shown but «اختر … لعرض التقرير.», the chip opened, «تطبيق» disabled until set', () => {
    const { el, host, render } = setup((h) => (h.query = fakeQuery({ accountId: '', from: '', to: '', warehouseId: '', sponsorId: '' })));
    expect(el.querySelector('[data-testid="report-missing"]')!.textContent).toContain('اختر الحساب لعرض التقرير.');
    expect(el.querySelector('[data-report-view]')).toBeNull();
    expect(el.querySelector('[data-editor="accountId"]')).not.toBeNull();
    expect(el.querySelector('[data-chip="accountId"]')!.classList).toContain('rchip--missing');
    host.query.set('warehouseId', 'w1');
    render();
    expect(el.querySelector('[data-testid="report-apply"]')!.closest('button')!.disabled).toBe(true);
    host.query.set('accountId', 'a1');
    render();
    expect(el.querySelector('[data-testid="report-apply"]')!.closest('button')!.disabled).toBe(false);
  });

  it('«+ فلتر» adds an optional filter with its editor open; ✕ clears an optional chip at once', () => {
    const { el, host, render, chips } = setup((h) => (h.query = fakeQuery({ accountId: 'a1', from: '', to: '', warehouseId: 'w1', sponsorId: '' })));
    expect(chips()).toEqual(['accountId', 'warehouseId']);
    (el.querySelector('.rchip__add') as HTMLButtonElement).click();
    render();
    expect([...el.querySelectorAll('[data-add]')].map((b) => b.getAttribute('data-add'))).toEqual(['from', 'sponsorId']);
    (el.querySelector('[data-add="from"]') as HTMLButtonElement).click();
    render();
    expect(chips()).toContain('from');
    expect(el.querySelector('[data-editor="from"]')).not.toBeNull();
    // the required chip has no ✕; the optional one with a value does
    expect(el.querySelector('[data-chip="accountId"] .rchip__clear')).toBeNull();
    (el.querySelector('[data-chip="warehouseId"] .rchip__clear') as HTMLButtonElement).click();
    render();
    expect(host.query.applied()['warehouseId']).toBe('');
  });

  it('a custom filter renders the screen-owned editor with the pending value and a setter', () => {
    const { el, host, render } = setup();
    host.model.set(vm({ filters: vm().filters.map((f) => (f.kind === 'custom' ? { ...f, editor: host.editor() } : f)) }));
    render();
    (el.querySelector('.rchip__add') as HTMLButtonElement).click();
    render();
    (el.querySelector('[data-add="sponsorId"]') as HTMLButtonElement).click();
    render();
    const editor = el.querySelector('.custom-editor') as HTMLButtonElement;
    expect(editor.textContent).toBe('none');
    editor.click();
    render();
    expect(host.query.values()['sponsorId']).toBe('s9');
  });

  it('copies the link with a toast, prints with the applied filters and the date, and emits the CSV export', async () => {
    const write = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    vi.useFakeTimers();
    const { el, host, render } = setup();
    const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.includes(text))!;
    button('نسخ الرابط').click();
    await Promise.resolve();
    expect(write).toHaveBeenCalledWith(location.href);
    button('طباعة').click();
    vi.runAllTimers();
    render();
    expect(print).toHaveBeenCalled();
    const sub = el.querySelector('.ams-print__sub')!.textContent!;
    expect(sub).toContain('الحساب: الخزينة');
    expect(sub).toContain('صفحة 1 من 3');
    expect(sub).toContain('طُبع في');
    button('تصدير CSV').click();
    expect(host.exports).toBe(1);
    button('Excel').click();
    expect(host.xlsx?.title).toBe(host.model().title);
    expect(host.xlsx?.meta).toContainEqual({ key: 'الحساب', value: 'الخزينة' });
    vi.useRealTimers();
    print.mockRestore();
  });

  it('shows the error state, and loading while not ready', () => {
    const { el, host, render } = setup();
    host.status.set('loading');
    render();
    expect(el.textContent).toContain('جارٍ التحميل…');
    host.status.set('error');
    render();
    expect(el.textContent).toContain('حدث خطأ أثناء تحميل التقرير.');
  });
});
