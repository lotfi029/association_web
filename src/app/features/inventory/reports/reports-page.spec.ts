import { HttpBackend, HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { delay } from 'rxjs/operators';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { INVENTORY_REPORTS } from './report-registry';
import { InventoryReportsPage } from './reports-page';

type Reply = Observable<HttpResponse<unknown>>;
const ok = (body: unknown, total: number): Reply => of(new HttpResponse({ body, headers: new HttpHeaders({ 'X-Total-Count': String(total) }) }));

/** The page over its registry, through the real router and HTTP client; only the wire is faked. */
describe('InventoryReportsPage', () => {
  let answer: (req: HttpRequest<unknown>) => Reply | null;
  let calls: HttpRequest<unknown>[];
  let denied: readonly string[];
  let print: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    answer = () => null;
    calls = [];
    denied = [];
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const handle = (req: HttpRequest<unknown>): Reply => {
      calls.push(req);
      return answer(req) ?? NEVER;
    };
    const has = (p: string) => !denied.includes(p);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'reports', component: InventoryReportsPage }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has, hasAny: (list: readonly string[]) => list.some(has), employeeId: () => null } },
      ],
    });
  });
  afterEach(() => print.mockRestore());

  const open = async (query: string) => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/reports?m=inventory&${query}`, InventoryReportsPage);
    const el = harness.routeNativeElement!;
    const settle = async () => {
      await new Promise((r) => setTimeout(r, 5));
      harness.detectChanges();
    };
    await settle();
    const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;
    return { harness, el, settle, button };
  };
  const address = () => TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParams;

  it('every report opens with exactly its own filters in the row, required first', async () => {
    const { harness, el, settle } = await open('r=stock-balance');
    for (const report of INVENTORY_REPORTS) {
      await harness.navigateByUrl(`/reports?m=inventory&r=${report.key}`);
      await settle();
      const wanted = [...report.filters.filter((f) => f.required), ...report.filters.filter((f) => !f.required)];
      const shown = [...el.querySelectorAll('[data-filter]')];
      expect(shown.map((f) => f.getAttribute('data-filter')), report.key).toEqual(wanted.map((f) => f.param));
      expect(shown.map((f) => f.querySelector('label')!.textContent!.trim()), report.key).toEqual(wanted.map((f) => f.label));
    }
  });

  it('a tick is written to the address and sent, from page 1; clearing the filters takes it back', async () => {
    answer = (req) => (req.url.endsWith('/stock-balance') ? of(new HttpResponse({ body: { rows: [], totalCount: 0, totalValue: 0 } })) : null);
    const { el, settle, button } = await open('r=stock-balance&page=3');
    el.querySelector<HTMLInputElement>('[data-filter="belowMinimum"] input')!.click();
    await settle();
    expect(address()).toEqual({ m: 'inventory', r: 'stock-balance', 'f.belowMinimum': 'true' });
    expect(calls.at(-1)!.params.get('belowMinimum')).toBe('true');
    expect(el.querySelector('[data-testid="report-no-match"]')).not.toBeNull();
    button('مسح التصفية').click();
    await settle();
    expect(address()).toEqual({ m: 'inventory', r: 'stock-balance' });
    expect(el.querySelector('[data-testid="report-no-match"]')).toBeNull();
  });

  it('prints every row with its name, though the names of the other pages were never asked for', async () => {
    denied = [BeneficiariesPermissions.Beneficiaries.View];
    const total = 230;
    answer = (req) => {
      if (req.url === '/api/inventory/lendings') {
        const [page, size] = [Number(req.params.get('page')), Number(req.params.get('pageSize'))];
        const all = Array.from({ length: total }, (_, i) => ({ number: `ع-${i + 1}`, familyId: `guid-${i + 1}`, periodTypeAr: 'شهر', statusAr: 'مفتوحة', openUnitCount: 1, unitCount: 1, daysOut: null }));
        return ok(all.slice(page * size, page * size + size), total);
      }
      if (req.url.includes('beneficiaries')) {
        const ids = req.params.getAll('ids') ?? [];
        return ok(ids.map((id) => ({ id, number: id, fullNameAr: `أسرة ${id.slice(5)}`, isActive: true })), ids.length).pipe(delay(30));
      }
      return ok([], 0); // the other reference lists
    };
    const { el, settle, button } = await open('r=lendings');
    let onPaper: string[] = [];
    print.mockImplementation(() => void (onPaper = [...el.querySelectorAll('tbody tr td:nth-child(2)')].map((c) => c.textContent!.trim())));
    button('طباعة').click();
    await vi.waitFor(async () => {
      await settle();
      expect(print).toHaveBeenCalled();
    });
    expect(onPaper).toEqual(Array.from({ length: total }, (_, i) => `أسرة ${i + 1}`));
    const pages = calls.filter((c) => c.url === '/api/inventory/lendings' && c.params.get('pageSize') === '200');
    expect(pages.map((c) => c.params.get('page'))).toEqual(['0', '1']);
  });

  describe('names that do not come while a print is prepared', () => {
    const busy = () => throwError(() => new HttpErrorResponse({ status: 503, error: { title: 'Lookups.Busy', status: 503, detail: 'الأسماء غير متاحة الآن.' } }));
    /** 25 lendings of 25 families; `names` answers their lookup. */
    const lendings = (names: (req: HttpRequest<unknown>) => Reply) => (req: HttpRequest<unknown>) => {
      if (req.url === '/api/inventory/lendings') {
        const [page, size] = [Number(req.params.get('page')), Number(req.params.get('pageSize'))];
        const all = Array.from({ length: 25 }, (_, i) => ({ number: `ع-${i + 1}`, familyId: `guid-${i + 1}`, periodTypeAr: 'شهر', statusAr: 'مفتوحة', openUnitCount: 1, unitCount: 1, daysOut: null }));
        return ok(all.slice(page * size, page * size + size), 25);
      }
      return req.url.includes('beneficiaries') || req.url === '/api/families' ? names(req) : ok([], 0);
    };
    const family = (id: string) => ({ id, number: id, fullNameAr: `أسرة ${id.slice(5)}`, isActive: true, familyNumber: id, nameAr: `أسرة ${id.slice(5)}`, status: 'Active' });

    it('a failed lookup shows the server\'s message and prints nothing', async () => {
      denied = [BeneficiariesPermissions.Beneficiaries.View];
      answer = lendings(busy);
      const { el, settle, button } = await open('r=lendings');
      button('طباعة').click();
      await vi.waitFor(async () => {
        await settle();
        expect(el.querySelector('[data-testid="report-print-error"]')!.textContent).toBe('الأسماء غير متاحة الآن.');
      });
      expect(print).not.toHaveBeenCalled();
    });

    it('a whole list that failed on screen is asked for again: names on paper once it answers, else no paper', async () => {
      let reply: () => Reply = busy;
      answer = lendings(() => reply());
      const { el, settle, button } = await open('r=lendings');
      button('طباعة').click();
      await vi.waitFor(async () => {
        await settle();
        expect(el.querySelector('[data-testid="report-print-error"]')).not.toBeNull();
      });
      expect(print).not.toHaveBeenCalled();
      reply = () => ok(Array.from({ length: 25 }, (_, i) => family(`guid-${i + 1}`)), 25);
      let last = '';
      print.mockImplementation(() => void (last = el.querySelector('tbody tr:last-child td:nth-child(2)')!.textContent!.trim()));
      button('طباعة').click();
      await vi.waitFor(async () => {
        await settle();
        expect(print).toHaveBeenCalled();
      });
      expect(last).toBe('أسرة 25');
    });

    it('an id the server does not know prints as «—»', async () => {
      denied = [BeneficiariesPermissions.Beneficiaries.View];
      answer = lendings((req) => ok((req.params.getAll('ids') ?? []).filter((id) => id !== 'guid-25').map(family), 0));
      const { el, settle, button } = await open('r=lendings');
      let onPaper: string[] = [];
      print.mockImplementation(() => void (onPaper = [...el.querySelectorAll('tbody tr td:nth-child(2)')].map((c) => c.textContent!.trim())));
      button('طباعة').click();
      await vi.waitFor(async () => {
        await settle();
        expect(print).toHaveBeenCalled();
      });
      expect(onPaper.slice(-2)).toEqual(['أسرة 24', '—']);
    });
  });
});
