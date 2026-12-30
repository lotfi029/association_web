import { HttpBackend, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FinancePermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { LoanCollectionsPage } from './loan-collections';

const { View, Manage, Collect } = FinancePermissions.Loans;
/** What each column takes at least, in px, with a flagged row in the list (reckoned from the page's font and the cells' padding). */
const WIDTHS: Readonly<Record<string, number>> = {
  'رقم المستند': 157,
  'التاريخ': 110,
  'المستفيد': 232,
  'رقم القرض': 149,
  'القرية': 75,
  'القسط': 64,
  'المبلغ': 78,
  'قيمة القسط': 90,
  'المطابقة': 274,
  'الحالة': 89,
  'الخطوة التالية': 170,
};
const collection = (id: string, flagged: boolean) => ({
  transactionId: id, number: `TX_2026_00000${id}`, date: '2026-12-30', loanId: 'l', loanNumber: 'LN_2026_000001', borrowerId: 'b', borrowerName: 'مستفيد', nationalId: '29001010000001',
  villageId: 'v', villageNameAr: 'فيديمين', installmentNo: 1, amount: flagged ? 500 : 900, scheduledInstallment: 900, check: flagged ? 'AmountDiffers' : 'Ok', status: 'Approved',
  needsReview: flagged, reversed: false,
});

/** «التحصيلات» over its own services and HTTP client; only the wire and the widths are faked. */
describe('LoanCollectionsPage', () => {
  let items: unknown[];
  let held: readonly string[];

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    held = [View, Manage, Collect];
    const handle = (req: HttpRequest<unknown>) => {
      if (req.url === '/api/finance/loans/collections') return of(new HttpResponse({ body: { items, totalCount: items.length, page: 1, pageSize: 50 } }));
      return /\/(centers|villages|projects|products)$/.test(req.url) ? of(new HttpResponse({ body: [] })) : NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'finance/loans', component: LoanCollectionsPage }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)), employeeId: () => null } },
      ],
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([[false], [true]])('its documents go to a file for who reads «الحركات» only: %s', async (reads) => {
    items = [collection('1', false)];
    if (reads) held = [...held, FinancePermissions.Transactions.View];
    expect((await open(1118)).el.querySelector('tr[data-row-id="1"] [role="checkbox"]') !== null).toBe(reads);
  });

  const open = async (room: number) => {
    const width = (th: Element) => WIDTHS[th.textContent!.trim()] ?? 44; // the ticks
    vi.stubGlobal('innerWidth', 1440);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.localName === 'th') return width(this);
      return this.localName === 'table' ? Math.max(room, [...this.querySelectorAll('thead th')].reduce((sum, th) => sum + width(th), 0)) : room;
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/finance/loans', LoanCollectionsPage);
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r));
      harness.detectChanges();
    }
    const el = harness.routeNativeElement!;
    return { el, titles: [...el.querySelectorAll('[data-testid="collections-table"] thead th')].map((th) => th.textContent!.trim()) };
  };

  it('keeps «المطابقة», with «تحتاج مراجعة» on a flagged row, on a desktop that lacks room for every column', async () => {
    items = [collection('1', true), collection('2', false)];
    const { el, titles } = await open(1118);
    expect(titles).toContain('المطابقة');
    const mark = (id: string) => el.querySelector(`tr[data-row-id="${id}"] [data-testid="collection-needs-review"]`)?.textContent?.trim();
    expect([mark('1'), mark('2')]).toEqual(['تحتاج مراجعة', undefined]);
  });
});
