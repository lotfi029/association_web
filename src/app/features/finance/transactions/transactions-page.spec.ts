import { HttpBackend, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import type { TransactionSummary } from '@data/finance/models/transaction.model';
import { TransactionsPage } from './transactions-page';

const LIST = '/api/finance/transactions';

const row = (id: string, source?: string) =>
  ({
    id, number: `TX-${id}`, type: 'Income', status: 'Approved', date: '2026-12-01', amount: 5, fundId: 'F1', fundNameAr: 'صندوق', toFundId: null, accountId: 'A1',
    accountNameAr: 'الخزينة', isSystemGenerated: false, needsReview: false, notes: `بيان ${id}`, ...(source ? { source } : {}),
  }) as unknown as TransactionSummary;

/** «المصدر» on the register: the page through the real router and HTTP client; only the wire is faked. */
describe('TransactionsPage: «المصدر»', () => {
  let calls: HttpRequest<unknown>[];
  let rows: readonly TransactionSummary[];

  beforeEach(() => {
    calls = [];
    rows = [row('1', 'Kitchen'), row('2', 'Manual')];
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const handle = (req: HttpRequest<unknown>): Observable<HttpResponse<unknown>> => {
      calls.push(req);
      if (req.url === '/api/finance/funds') return of(new HttpResponse({ body: [{ id: 'F1', code: 'F1', nameAr: 'صندوق', kind: 'General', isActive: true }] }));
      if (req.url === LIST) return of(new HttpResponse({ body: { items: rows, totalCount: 60, page: 1, pageSize: 20 } }));
      return NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'finance/transactions', component: TransactionsPage }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, employeeId: () => null } },
      ],
    });
  });

  const open = async (query = '') => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/finance/transactions?tab=register${query}`, TransactionsPage);
    const el = harness.routeNativeElement!;
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        await new Promise((r) => setTimeout(r, 5));
        harness.detectChanges();
      }
    };
    await settle();
    const press = async (text: string) => {
      [...el.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(text))!.click();
      await settle();
    };
    const source = () => el.querySelector<HTMLSelectElement>('[data-testid="source-filter"] select')!;
    const choose = async (value: string) => {
      source().value = value;
      source().dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
    };
    return { el, press, source, choose };
  };
  /** The list's own last call (a view's count asks for one row). */
  const asked = () => calls.filter((c) => c.url === LIST && c.params.get('size') !== '1').at(-1)!.params;
  const address = () => TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParams;

  it('is part of the row; an API that does not send it, or sends an unknown one, shows «—»', async () => {
    rows = [row('1', 'Kitchen'), row('2'), row('3', 'Payroll')];
    const { el } = await open();
    const at = [...el.querySelectorAll('thead th')].findIndex((t) => t.textContent!.trim() === 'المصدر');
    expect([...el.querySelectorAll('tbody tr')].map((r) => r.children[at].textContent!.trim())).toEqual(['المطبخ', '—', '—']);
  });

  it('filters the list and is kept in the address', async () => {
    const { press, source, choose } = await open();
    expect(asked().has('source')).toBe(false);
    await press('الفلاتر');
    expect([...source().options].map((o) => o.textContent!.trim())).toEqual(['كل المصادر', 'المخزن', 'المطبخ', 'احتياجات الأسر', 'الكفالات', 'القرض الحسن', 'إدخال يدوي']);
    await choose('Kitchen');
    expect(asked().get('source')).toBe('Kitchen');
    expect(address()).toEqual({ tab: 'register', source: 'Kitchen' });
    await choose('');
    expect(asked().has('source')).toBe(false);
    expect(address()).toEqual({ tab: 'register' });
  });

  it('chosen on a later page goes back to page 1 and stays in the address', async () => {
    const { press, choose } = await open('&page=2');
    await press('الفلاتر');
    await choose('Loans');
    expect(address()).toEqual({ tab: 'register', source: 'Loans' });
    expect([asked().get('source'), asked().get('page')]).toEqual(['Loans', '1']);
  });

  it('an address with a source opens on it, on its page, with the filters shown', async () => {
    const { source } = await open('&source=Needs&page=2');
    expect([asked().get('source'), asked().get('page')]).toEqual(['Needs', '2']);
    expect(source().value).toBe('Needs');
  });

  it('an unknown source in the address is never sent', async () => {
    await open('&source=Payroll');
    expect(asked().has('source')).toBe(false);
  });

  it('«مسح التصفية» clears it with the party, from the address too, on a later page as well', async () => {
    const { press } = await open('&source=Kitchen&partyType=Association&page=2');
    expect([asked().get('source'), asked().get('partyType')]).toEqual(['Kitchen', 'Association']);
    await press('مسح التصفية');
    expect([asked().has('source'), asked().has('partyType')]).toEqual([false, false]);
    expect(address()).toEqual({ tab: 'register' });
  });

  it('takes part in the saved views: no fixed view is the current one while it is set, and picking one clears it', async () => {
    const { el, press } = await open('&source=Kitchen');
    const on = () => [...el.querySelectorAll('.ams-views__view--on')].map((v) => v.getAttribute('data-view'));
    expect(on()).toEqual([]);
    await press('كل الحركات');
    expect(on()).toEqual(['all']);
    expect(asked().has('source')).toBe(false);
    expect(address()).toEqual({ tab: 'register' });
  });
});
