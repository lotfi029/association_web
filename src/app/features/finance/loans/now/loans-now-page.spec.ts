import { HttpBackend, HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FinancePermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { addDays, todayCairo } from '@util/date';
import { LoansNowPage } from './loans-now-page';

type Reply = Observable<HttpResponse<unknown>>;
const LOANS = '/api/finance/loans';
const { View, Manage, Collect, Setup } = FinancePermissions.Loans;
const day = (n: number): string => addDays(todayCairo(), n);

const loan = (id: string, status: string, figures: object = {}, patch: object = {}) => ({
  id, number: `LN_${id}`, borrowerId: `b-${id}`, borrowerName: `مستفيد ${id}`, nationalId: `2900101000000${id}`, phone: '01012345678', centerNameAr: 'سنورس',
  villageNameAr: 'فيديمين', productNameAr: 'تمويل', amount: 12000, installmentCount: 12, installmentAmount: 900, lastInstallmentAmount: 900, status, isOpeningBalance: false,
  figures: { remaining: 9000, paidCount: 1, late: 0, requiredThisMonth: 1, amountThisMonth: 900, paidThisMonth: 0, firstUnpaid: null, displayStatus: 'Regular', ...figures },
  ...patch,
});

/** What a column takes at least, in px, reckoned from the page's font and the cells' padding. */
const WIDTHS: Readonly<Record<string, number>> = {
  'المستفيد': 268,
  'المركز — القرية': 133,
  'نوع التمويل': 132,
  'المطلوب': 198,
  'الموعد': 132,
  'مدفوع الشهر': 125,
  'الباقي على القرض': 125,
  'الحالة': 125,
};
const PARTS: Readonly<Record<string, number>> = { 'worklist-collect': 99, 'worklist-next': 97, 'worklist-more': 69 };
/** «الخطوة التالية» takes what its buttons need beside each other, «تواصل» its links, or its second line. */
function widthOf(th: HTMLTableCellElement): number {
  const title = th.textContent!.trim();
  const cells = [...th.closest('table')!.tBodies[0].rows].map((r) => r.cells[th.cellIndex]);
  const has = (cell: Element, id: string) => cell.querySelector(`[data-testid="${id}"]`) !== null;
  if (title === 'الخطوة التالية') return 40 + Math.max(...cells.map((c) => Object.keys(PARTS).filter((id) => has(c, id)).reduce((sum, id) => sum + PARTS[id] + 8, -8)));
  if (title === 'تواصل') return cells.some((c) => has(c, 'last-contact')) ? 149 : 116;
  return WIDTHS[title];
}

/** «المطلوب الآن» over its own service, router and HTTP client; only the wire is faked. */
describe('LoansNowPage', () => {
  let loans: Record<string, unknown[]>;
  let held: readonly string[];
  let failing: boolean;
  /** The active projects; with none a step of the setup is missing. */
  let projects: number;
  let calls: HttpRequest<unknown>[];

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    failing = false;
    projects = 1;
    calls = [];
    held = [View, Manage, Collect, Setup];
    loans = {
      Active: [
        loan('1', 'Active', { firstUnpaid: day(3) }),
        loan('2', 'Active', { firstUnpaid: day(-20), late: 1, displayStatus: 'Late' }, { phone: null }),
        loan('3', 'Active', { firstUnpaid: day(-60), late: 2, displayStatus: 'Late' }),
        loan('4', 'Active', { firstUnpaid: day(8) }),
      ],
      Draft: [loan('5', 'Draft')],
      AwaitingApproval: [loan('6', 'AwaitingApproval', {}, { isOpeningBalance: true })],
      PayoutPending: [],
    };
    const handle = (req: HttpRequest<unknown>): Reply => {
      calls.push(req);
      if (req.method === 'POST' && req.url.endsWith('/contacts')) return of(new HttpResponse({ status: 201, body: { id: 'c1' } }));
      if (req.url === `${LOANS}/readiness`) return of(new HttpResponse({ body: { loanFundId: 'f', inScope: true, activeAccounts: 1, availableBalance: 1, largestAccountAvailable: 1, activeProducts: 1, centersWithActiveVillage: 1, activeProjects: projects } }));
      if (req.url === LOANS) {
        if (failing) return throwError(() => new HttpErrorResponse({ status: 500, error: null }));
        const rows = loans[req.params.get('lifecycle') ?? ''] ?? [];
        return of(new HttpResponse({ body: rows, headers: new HttpHeaders({ 'X-Total-Count': String(rows.length) }) }));
      }
      if (/\/(centers|villages|projects|products)$/.test(req.url)) return of(new HttpResponse({ body: [] }));
      return NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'finance/loans', component: LoansNowPage }]),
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

  /** The page in a window of this width, whose list has this much room. */
  const desktop = (innerWidth: number, room: number) => {
    vi.stubGlobal('innerWidth', innerWidth);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      if (this instanceof HTMLTableCellElement) return widthOf(this);
      return this.localName === 'table' ? Math.max(room, [...this.querySelectorAll('th')].reduce((sum, th) => sum + widthOf(th), 0)) : room;
    });
  };
  const titles = (el: Element) => [...el.querySelectorAll('[data-testid="worklist"] thead th')].map((th) => th.textContent!.trim());

  const open = async (query = '') => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/finance/loans${query}`, LoansNowPage);
    const el = harness.routeNativeElement!;
    const settle = async () => {
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r));
        harness.detectChanges();
      }
    };
    await settle();
    const row = (id: string) => el.querySelector<HTMLElement>(`tr[data-row-id="${id}"]`);
    const order = () => [...el.querySelectorAll('tr [data-loan]')].map((r) => r.getAttribute('data-loan'));
    const press = async (target: Element | null | undefined) => {
      (target?.querySelector('button') ?? (target as HTMLElement)).click();
      await settle();
    };
    return { el, row, order, press, settle };
  };

  it('holds the late, the due soon and the waiting, the most late first', async () => {
    const { order, el } = await open();
    expect(order()).toEqual(['LN_3', 'LN_2', 'LN_1', 'LN_5', 'LN_6']);
    expect([...el.querySelectorAll('[data-view]')].map((v) => v.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['الكل 5', 'متأخر 2', 'مستحق قريبًا 1', 'ينتظر الصرف أو التفعيل 2']);
  });

  it('each row has its own button', async () => {
    const { row } = await open();
    const next = (id: string) => row(id)!.querySelector('[data-next]')!;
    expect(['3', '1', '5', '6'].map((id) => `${next(id).getAttribute('data-next')} ${next(id).textContent!.trim()}`)).toEqual(['collect تحصيل قسط', 'collect تحصيل قسط', 'payout صرف القرض', 'activate تفعيل القرض']);
  });

  it('a ready list, the centre and the village are read from the URL and written to it', async () => {
    const { order, el, press } = await open('?tab=dashboard&center=c1&village=v1&show=wait');
    expect(order()).toEqual(['LN_5', 'LN_6']);
    expect(calls.filter((c) => c.url === LOANS).every((c) => c.params.get('centerId') === 'c1' && c.params.get('villageId') === 'v1')).toBe(true);
    await press(el.querySelector('[data-view="late"]'));
    expect(order()).toEqual(['LN_3', 'LN_2']);
    expect(TestBed.inject(Router).url).toBe('/finance/loans?tab=dashboard&center=c1&village=v1&show=late');
  });

  it('`?collect=` opens the collection of that loan once: with it on screen the address no longer asks for it', async () => {
    const { el, settle } = await open('?tab=dashboard&show=late&collect=2');
    const collecting = () => el.querySelector('app-collect-dialog [role="dialog"]');
    expect(collecting()).not.toBeNull();
    expect(calls.some((c) => c.url === `${LOANS}/2`)).toBe(true);
    expect(TestBed.inject(Router).url).toBe('/finance/loans?tab=dashboard&show=late');
    // The same loan is asked for again, as from another notification.
    await TestBed.inject(Router).navigateByUrl('/finance/loans?tab=dashboard&collect=3');
    await settle();
    expect(calls.some((c) => c.url === `${LOANS}/3`)).toBe(true);
    expect(TestBed.inject(Router).url).toBe('/finance/loans?tab=dashboard');
  });

  it('`?collect=` opens nothing for who may not collect', async () => {
    held = [View];
    const { el } = await open('?tab=dashboard&collect=2');
    expect(el.querySelector('app-collect-dialog [role="dialog"]')).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/finance/loans?tab=dashboard');
  });

  it('a row with a phone calls and writes; one with none says so and offers «تعديل المستفيد»', async () => {
    const { row } = await open();
    const edit = (id: string) => row(id)!.querySelector('[data-action-id="edit"]');
    expect(row('3')!.querySelector('[data-testid="tel-link"]')!.getAttribute('href')).toBe('tel:01012345678');
    expect(row('3')!.querySelector('[data-testid="wa-link"]')!.getAttribute('href')).toBe('https://wa.me/201012345678');
    expect(row('2')!.textContent).toContain('لا يوجد رقم');
    expect([edit('2'), edit('3')].map((e) => e !== null)).toEqual([true, false]);
  });

  it('at 1440 «تواصل», «المطلوب» and «الموعد» stay, with a row without a phone and an existing loan that waits, before and after a contact is recorded', async () => {
    desktop(1440, 1118);
    const { el, row, press } = await open();
    const all = 'المستفيد، المطلوب، الموعد، الحالة، تواصل، الخطوة التالية';
    expect(row('2')!.textContent).toContain('لا يوجد رقم');
    expect(row('6')!.querySelectorAll('ams-pill')).toHaveLength(2);
    expect(titles(el).join('، ')).toBe(all);
    await press(row('2')!.querySelector('[data-action-id="Promised"]'));
    expect(row('2')!.querySelector('[data-testid="last-contact"]')).not.toBeNull();
    expect(titles(el).join('، ')).toBe(all);
  });

  it.each([
    [1366, 1044, 'المستفيد، المطلوب، الحالة، تواصل، الخطوة التالية'],
    [1280, 958, 'المستفيد، المطلوب، الحالة، تواصل، الخطوة التالية'],
    [1181, 780, 'المستفيد، الحالة، تواصل، الخطوة التالية'],
  ])('at %i, with the same rows, «الموعد» leaves before «المطلوب», and «تواصل» last', async (innerWidth, room, wanted) => {
    desktop(innerWidth, room);
    const { el } = await open();
    expect(titles(el).join('، ')).toBe(wanted);
  });

  it('an existing loan that waits for «تفعيل القرض» says so, and speaks of no approval', async () => {
    const { row } = await open();
    expect([...row('6')!.querySelectorAll('ams-pill')].map((p) => p.textContent!.trim())).toEqual(['بانتظار التفعيل', 'قرض قائم']);
  });

  it('«تواصل» holds links and text; every button of a row is in its last column: the main one, then «المزيد» where it holds something', async () => {
    const { el, row } = await open();
    const at = (title: string) => titles(el).indexOf(title);
    const ids = (cell: Element) => [...cell.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid'));
    const cells = (id: string) => [...row(id)!.querySelectorAll('td')];
    expect(ids(cells('3')[at('تواصل')])).toEqual(['tel-link', 'wa-link']);
    expect(cells('2')[at('تواصل')].textContent!.trim()).toBe('لا يوجد رقم');
    expect([...row('2')!.querySelectorAll('button')].every((b) => b.closest('td') === row('2')!.lastElementChild)).toBe(true);
    expect(['3', '2', '6'].map((id) => ids(cells(id)[at('الخطوة التالية')]))).toEqual([['worklist-collect', 'worklist-more'], ['worklist-collect', 'worklist-more'], ['worklist-next']]);
    const menu = (id: string) => [...row(id)!.querySelector('.ams-menu-button__pop')!.children].map((e) => e.textContent!.trim());
    const outcomes = ['نتيجة التواصل', 'وعد بالسداد', 'لا يرد', 'سدد بالفعل', 'مسافر / مريض', 'يرفض', 'سيجدد', 'سيتوقف'];
    expect([menu('3'), menu('2')]).toEqual([outcomes, [...outcomes, 'تعديل المستفيد']]);
  });

  it.each([
    ['who only collects has the outcomes alone', [View, Collect], ['Promised,NoAnswer,AlreadyPaid,TravellingOrIll,Refuses,WillRenew,WillStop', 'Promised,NoAnswer,AlreadyPaid,TravellingOrIll,Refuses,WillRenew,WillStop', '']],
    ['who only manages has «تعديل المستفيد» alone, on a waiting loan too', [View, Manage], ['edit', '', 'edit']],
  ])('%s', async (_, permissions, wanted) => {
    held = permissions;
    loans['Draft'] = [loan('5', 'Draft', {}, { phone: null })];
    const { row } = await open();
    expect(['2', '3', '5'].map((id) => [...row(id)!.querySelectorAll('[data-action-id]')].map((e) => e.getAttribute('data-action-id')).join())).toEqual(wanted);
  });

  it('Escape closes «المزيد», and the focus is on its button', async () => {
    const { el, row, press, settle } = await open();
    const toggle = row('3')!.querySelector('[data-testid="worklist-more"]');
    const shown = () => el.querySelectorAll('.ams-menu-button__pop:not([hidden]) [data-action-id]');
    await press(toggle);
    expect(shown()).toHaveLength(7);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(shown()).toHaveLength(0);
    expect(document.activeElement).toBe(toggle);
  });

  it('on a phone a card has every action, once', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('560px'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { el } = await open();
    expect(el.querySelector('[data-testid="worklist"] table')).toBeNull();
    const actions = (id: string) => [...el.querySelectorAll(`[data-row-id="${id}"] :is(a, ams-button, button)[data-testid], [data-row-id="${id}"] [data-action-id="edit"]`)].map((e) => e.getAttribute('data-testid') ?? 'edit');
    expect(actions('3')).toEqual(['now-open', 'tel-link', 'wa-link', 'worklist-collect', 'worklist-more']);
    expect(actions('2')).toEqual(['now-open', 'worklist-collect', 'worklist-more', 'edit']);
  });

  it('«نتيجة التواصل» is sent with the reason of the row, and shown on it', async () => {
    const { row, press } = await open();
    for (const [id, reason] of [['3', 'Overdue'], ['1', 'DueThisMonth']]) {
      await press(row(id)!.querySelector('[data-testid="worklist-more"]'));
      await press(row(id)!.querySelector('[data-action-id="Promised"]'));
      const sent = calls.filter((c) => c.method === 'POST').at(-1)!;
      expect(sent.url).toBe(`${LOANS}/${id}/contacts`);
      expect(sent.body).toMatchObject({ reason, outcome: 'Promised' });
      expect(row(id)!.querySelector('[data-testid="last-contact"]')).not.toBeNull();
    }
    expect(row('5')!.querySelector('[data-testid="worklist-more"]')).toBeNull();
  });

  it('a reader sees the rows with no button that would be refused', async () => {
    held = [View];
    const { order, el } = await open();
    expect(order()).toHaveLength(5);
    expect(el.querySelectorAll('[data-next], [data-testid="worklist-more"], [data-action-id], [data-testid="dash-collect"], [data-testid="now-new-loan"]')).toHaveLength(0);
  });

  /** association_docs#232: steps that the reader can only ask someone else to do must not push the loans out of sight. */
  describe('«ابدأ هنا», while a step of the setup is missing', () => {
    beforeEach(() => (projects = 0));
    const parts = (el: Element) => [...el.querySelectorAll('app-loan-start-panel, [data-testid="worklist"], [data-testid="now-none"]')].map((e) => e.getAttribute('data-testid') ?? 'steps');

    it('who can do none of the steps has the loans first, also while a search finds nothing', async () => {
      held = [View];
      const { el, settle } = await open();
      expect(parts(el)).toEqual(['worklist', 'steps']);
      const search = el.querySelector<HTMLInputElement>('[data-testid="now-search"]')!;
      search.value = 'لا أحد بهذا الاسم';
      search.dispatchEvent(new Event('input'));
      await settle();
      expect(parts(el)).toEqual(['now-none', 'steps']);
    });

    it('and while the chosen list is empty', async () => {
      held = [View];
      loans['Draft'] = loans['AwaitingApproval'] = [];
      const { el } = await open('?show=wait');
      expect(parts(el)).toEqual(['now-none', 'steps']);
    });

    it('who can do one has the steps first', async () => {
      const { el } = await open();
      expect(parts(el)).toEqual(['steps', 'worklist']);
    });

    it('with no loans at all the steps come first for everyone', async () => {
      held = [View];
      loans = {};
      const { el } = await open();
      expect(parts(el)).toEqual(['steps', 'now-none']);
    });
  });

  it('a failed read says so, never an empty list', async () => {
    failing = true;
    const { el, order } = await open();
    expect(order()).toEqual([]);
    expect(el.querySelector('[data-testid="now-none"]')).toBeNull();
    expect(el.querySelector('[data-testid="now-error"]')).not.toBeNull();
  });
});
