import { HttpBackend, HttpHeaders, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECORD_WINDOW, RecordRef } from '@core/nav/record-window';
import { PermissionService } from '@core/permissions/permission.service';
import { TYPING_DELAY_MS } from '@core/report/report-query';
import { shown } from '@util/shown.fixture';
import { KitchenReportsPage } from './kitchen-reports-page';
import { KITCHEN_REPORTS } from './report-registry';

/** The page over its registry, through the real router and HTTP client; only the wire is faked. */
describe('KitchenReportsPage', () => {
  let answer: (req: HttpRequest<unknown>) => Observable<HttpResponse<unknown>> | null;
  let calls: HttpRequest<unknown>[];
  let print: ReturnType<typeof vi.spyOn>;
  let opened: RecordRef[];
  let denied: readonly string[];

  beforeEach(() => {
    denied = [];
    answer = () => null;
    calls = [];
    opened = [];
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const handle = (req: HttpRequest<unknown>) => {
      calls.push(req);
      return answer(req) ?? NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'reports', component: KitchenReportsPage }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: RECORD_WINDOW, useValue: { open: (ref: RecordRef) => opened.push(ref) } },
        { provide: PermissionService, useValue: { has: (p: string) => !denied.includes(p), hasAny: () => true, employeeId: () => null } },
      ],
    });
  });
  afterEach(() => {
    print.mockRestore();
    vi.useRealTimers();
  });

  const open = async (query: string) => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/reports?m=kitchen&${query}`, KitchenReportsPage);
    const el = harness.routeNativeElement!;
    const settle = async (ms = 5) => {
      if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(ms);
      else await new Promise((r) => setTimeout(r, ms));
      harness.detectChanges();
    };
    await settle();
    return { harness, el, settle };
  };
  const address = () => TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParams;

  it('every report opens with exactly its own filters in the row, required first; one with none has no row', async () => {
    const { harness, el, settle } = await open('r=production-cost');
    for (const report of KITCHEN_REPORTS) {
      await harness.navigateByUrl(`/reports?m=kitchen&r=${report.key}`);
      await settle();
      const wanted = [...report.filters.filter((f) => f.required), ...report.filters.filter((f) => !f.required)];
      const shown = [...el.querySelectorAll('[data-filter]')];
      expect(shown.map((f) => f.getAttribute('data-filter')), report.key).toEqual(wanted.map((f) => f.param));
      expect(shown.map((f) => f.querySelector('label')!.textContent!.trim()), report.key).toEqual(wanted.map((f) => f.label));
      expect(!!el.querySelector('[data-testid="report-filters"]'), report.key).toBe(wanted.length > 0);
    }
  });

  it('typing hours sends one request, after the last key', async () => {
    vi.useFakeTimers();
    const { el, settle } = await open('r=expiry');
    const hours = el.querySelector<HTMLInputElement>('[data-filter="withinHours"] input')!;
    const before = calls.length;
    for (const text of ['4', '48']) {
      hours.value = text;
      hours.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
    }
    expect(calls.length).toBe(before);
    await settle(TYPING_DELAY_MS + 50);
    expect(calls.slice(before).map((c) => c.params.get('withinHours'))).toEqual(['48']);
    expect(address()['f.withinHours']).toBe('48');
  });

  it('hours still being typed do not follow to the next report', async () => {
    vi.useFakeTimers();
    const { harness, el, settle } = await open('r=expiry');
    const hours = el.querySelector<HTMLInputElement>('[data-filter="withinHours"] input')!;
    hours.value = '48';
    hours.dispatchEvent(new Event('input', { bubbles: true }));
    await harness.navigateByUrl('/reports?m=kitchen&r=production-cost');
    await settle(TYPING_DELAY_MS + 50);
    expect(address()).toEqual({ m: 'kitchen', r: 'production-cost' });
  });

  it('a row report asks once for the rows the window holds, up to 500; one of several tables has no footer', async () => {
    answer = (req) =>
      req.url.endsWith('/returns') ? of(new HttpResponse({ body: [{ number: 'م-1' }], headers: new HttpHeaders({ 'X-Total-Count': '300' }) })) : null;
    const { harness, el, settle } = await open('r=returns');
    await settle();
    const sizes = calls.filter((c) => c.url.endsWith('/returns')).map((c) => c.params.get('pageSize'));
    expect(sizes.length).toBe(1);
    const buttons = [...el.querySelectorAll('[data-testid="list-pager"] [role="group"] button')].map((b) => b.textContent!.trim());
    expect(buttons).toEqual([`حسب الشاشة (${sizes[0]})`, '20', '100', '500']);
    await harness.navigateByUrl('/reports?m=kitchen&r=distribution');
    await settle();
    expect(el.querySelector('[data-testid="list-pager"]')).toBeNull();
  });

  it('a production line has its meal first, its number under it and its state in a pill; its name opens it', async () => {
    const line = { lineId: 'l1', number: 'PL-1', mealNameAr: 'أرز ودجاج', status: 'Ready', plannedDate: '2026-12-01', plannedServings: 10, producedServings: 0 };
    answer = (req) => (req.url.endsWith('/production-cost') ? of(new HttpResponse({ body: [line], headers: new HttpHeaders({ 'X-Total-Count': '1' }) })) : null);
    const { el, settle } = await open('r=production-cost');
    await settle();
    expect([...el.querySelectorAll('th')].slice(0, 2).map((h) => h.textContent!.replace('↕', '').trim())).toEqual(['الوجبة', 'الحالة']);
    expect([...el.querySelectorAll('tbody .ams-name > *')].map((x) => x.textContent)).toEqual(['أرز ودجاج', 'PL-1']);
    expect(el.querySelector('tbody ams-pill')!.textContent!.trim()).not.toBe('—');
    el.querySelector<HTMLElement>('tbody .ams-name .ams-opener')!.click();
    expect(opened).toEqual([{ kind: 'kitchenLine', id: 'l1' }]);
  });

  it('the expiry tables sort on their own: figures as numbers, times as times', async () => {
    const batch = (number: string, remaining: number, useByUtc: string) => ({ number, mealNameAr: 'أرز', produced: 2000, remaining, useByUtc, isExpired: false, value: null });
    const batches = [batch('B-1', 1000, '2026-12-02T10:00:00Z'), batch('B-2', 900, '2027-01-01T10:00:00Z'), batch('B-3', 20, '2026-11-30T10:00:00Z')];
    answer = (req) => (req.url.endsWith('/expiry') ? of(new HttpResponse({ body: { withinHours: 24, batches, losses: [] } })) : null);
    const { el, settle } = await open('r=expiry');
    await settle();
    const press = async (label: string) => {
      [...el.querySelectorAll<HTMLElement>('th .ams-sort')].find((b) => b.textContent!.includes(label))!.click();
      await settle();
      return [...el.querySelectorAll('tbody .ams-name__code')].map((c) => c.textContent);
    };
    expect(await press('المتبقي')).toEqual(['B-3', 'B-2', 'B-1']);
    expect(await press('صالحة حتى')).toEqual(['B-3', 'B-1', 'B-2']);
    expect(address()['sort']).toBe('useBy');
  });

  describe('the store stock, a row report, sorted by the server', () => {
    /** The rows as the server gives them, whatever the sort. */
    const stock = (req: HttpRequest<unknown>) => {
      if (req.url === '/api/exports/xlsx') return of(new HttpResponse({ body: new Blob(['x']) }));
      if (!req.url.endsWith('/store-stock')) return null;
      if (req.params.has('format')) return of(new HttpResponse({ body: new Blob(['x']) }));
      const names = req.params.get('sort') === 'qty' ? ['سكر', 'أرز'] : ['أرز', 'سكر'];
      const body = names.map((itemNameAr, i) => ({ itemNameAr, storeNameAr: 'مخزن', qty: 9 - i, attributed: 0, shared: 0, rate: null, value: null }));
      return of(new HttpResponse({ body, headers: new HttpHeaders({ 'X-Total-Count': '60' }) }));
    };
    const titles = (el: HTMLElement) => [...el.querySelectorAll('th .ams-sort')].map((b) => b.textContent!.replace(/[↕↑↓]/, '').trim());
    const sent = () => calls.filter((c) => c.url.endsWith('/store-stock')).map((c) => c.params.get('sort'));

    it('a pressed title is one request, from page 1, and the rows stay as they come', async () => {
      answer = stock;
      const { el, settle } = await open('r=store-stock&page=2&pageSize=20');
      await settle();
      expect(titles(el)).toEqual(['الصنف', 'المخزن', 'الرصيد', 'المحتجز للبنود', 'المشترك', 'السعر', 'القيمة']);
      [...el.querySelectorAll<HTMLElement>('th .ams-sort')].find((b) => b.textContent!.includes('الرصيد'))!.click();
      await settle();
      await settle();
      expect(address()).toEqual({ m: 'kitchen', r: 'store-stock', pageSize: '20', sort: 'qty' });
      expect([...el.querySelectorAll('tbody td:first-child')].map((c) => c.textContent!.trim())).toEqual(['سكر', 'أرز']);
      expect(calls.filter((c) => c.url.endsWith('/store-stock')).map((c) => `${c.params.get('page')} ${c.params.get('sort')}`)).toEqual(['1 null', '0 qty']);
    });

    it('for who does not see the money its titles are plain, and an address that names one sends no sort', async () => {
      denied = ['Kitchen.Costing.View'];
      answer = stock;
      const { el, settle } = await open('r=store-stock&sort=-value');
      await settle();
      expect(titles(el)).toEqual(['الصنف', 'المخزن', 'الرصيد', 'المحتجز للبنود', 'المشترك']);
      expect(el.querySelectorAll('th').length).toBe(7);
      expect(sent()).toEqual([null]);
    });

    it('the CSV, the Excel sheet and the paper ask for the sort of the screen', async () => {
      const real = [URL.createObjectURL, URL.revokeObjectURL] as const;
      let files = 0;
      URL.createObjectURL = () => (files++, 'blob:x');
      URL.revokeObjectURL = () => undefined;
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
      try {
        answer = stock;
        const { el, settle } = await open('r=store-stock&sort=-value');
        await settle();
        const press = async (text: string, done: () => void) => {
          const before = sent().length;
          [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!.click();
          await vi.waitFor(done);
          await settle();
          return [...new Set(sent().slice(before))];
        };
        expect(await press('تصدير CSV', () => expect(files).toBe(1))).toEqual(['-value']);
        expect(await press('تصدير Excel', () => expect(files).toBe(2))).toEqual(['-value']);
        const before = sent().length;
        [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === 'طباعة')!.click();
        await vi.waitFor(() => expect(sent().length).toBeGreaterThan(before));
        expect(new Set(sent())).toEqual(new Set(['-value']));
      } finally {
        click.mockRestore();
        [URL.createObjectURL, URL.revokeObjectURL] = real;
      }
    });
  });

  it('prints every row of a paged report, 200 at a time from page 0', async () => {
    const all = Array.from({ length: 205 }, (_, i) => ({ number: `م-${i + 1}` }));
    answer = (req) => {
      if (!req.url.endsWith('/returns')) return null;
      const [page, size] = [Number(req.params.get('page')), Number(req.params.get('pageSize'))];
      return of(new HttpResponse({ body: all.slice(page * size, page * size + size), headers: new HttpHeaders({ 'X-Total-Count': '205' }) }));
    };
    const { el } = await open('r=returns&f.from=2026-01-01');
    const button = () => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === 'طباعة');
    await shown(el, () => button()?.disabled === false);
    // Awaited itself: drawing this many rows takes longer than `vi.waitFor` allows on a busy machine.
    const printed = new Promise<number>((resolve) => print.mockImplementation(() => resolve(el.querySelectorAll('tbody tr').length)));
    button()!.click();
    expect(await printed).toBe(205);
    const asked = calls.filter((c) => c.params.get('pageSize') === '200');
    expect(asked.map((c) => `${c.params.get('page')} ${c.params.get('from')}`)).toEqual(['0 2026-01-01', '1 2026-01-01']);
  });
});
