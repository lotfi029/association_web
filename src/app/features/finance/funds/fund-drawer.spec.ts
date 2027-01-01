import { HttpBackend, HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSE_PROGRAM } from '@core/nav/close-program';
import { PermissionService } from '@core/permissions/permission.service';
import type { FundAccessItem, FundChange, FundDocument, FundSummary } from '@data/finance/models/fund.model';
import { AmsDrawerPage } from '@ui/drawer/drawer-page';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { TypedWork } from '@ui/overlay/typed-work';
import { FundDrawer } from './fund-drawer';

const API = '/api/finance/funds';

const fund = (patch: Partial<FundSummary> = {}): FundSummary => ({
  id: 'f1', code: 'SCH', nameAr: 'صندوق التعليم', kind: 'Other', isSystem: false, isActive: true, notes: 'ملاحظة', balance: 100, cashBalance: -20, bankBalance: 120, accountCount: 2,
  waitingIn: 0, waitingOut: 75, waitingCount: 1, allowNegative: false, servesModule: null, ...patch,
});
const DOCUMENTS: readonly FundDocument[] = [
  {
    id: 'd1', number: 'TRF_0001', type: 'Transfer', status: 'Approved', date: '2026-12-20', amount: 60, effect: -60, accountNameAr: 'الخزينة', toAccountNameAr: 'خزينة المطبخ',
    categoryNameAr: null, counterpartyAr: null, notes: 'تمويل المطبخ', source: 'Manual', needsReview: false, otherFundNameAr: 'صندوق المطبخ',
  },
  {
    id: 'd2', number: 'EXP_0002', type: 'Expense', status: 'Draft', date: '2026-12-21', amount: 75, effect: null, accountNameAr: null, toAccountNameAr: null,
    categoryNameAr: 'كهرباء', counterpartyAr: 'شركة الكهرباء', notes: null, source: 'Manual', needsReview: false, otherFundNameAr: null,
  },
];
const CHANGES: readonly FundChange[] = [
  { atUtc: '2026-12-21T10:00:00Z', field: 'AllowNegative', from: 'false', to: 'true', byEmployeeId: 'e1', byNameAr: 'مدير النظام' },
  { atUtc: '2026-12-20T10:00:00Z', field: 'Created', from: null, to: null, byEmployeeId: null, byNameAr: null },
];
const person = (id: string): FundAccessItem => ({
  employeeId: id, employeeNumber: `EMP-${id}`, fullNameAr: `موظف ${id}`, isActive: true, grantedAtUtc: '2026-12-20T10:00:00Z', grantedBy: 'g1',
});

@Component({ imports: [FundDrawer], template: `<app-fund-drawer [fundId]="id()" (closed)="closes = closes + 1" (changed)="changes = changes + 1" />` })
class WindowHost {
  readonly id = signal<string | null>('f1');
  closes = 0;
  changes = 0;
}

@Component({ imports: [FundDrawer, AmsDrawerPage], template: `<div amsDrawerPage><app-fund-drawer fundId="f1" /></div>` })
class PageHost {}

/** A fund's window and page over the real HTTP client; only the wire is faked. */
describe('FundDrawer', () => {
  let calls: HttpRequest<unknown>[];
  let closings: unknown[];
  let shown: FundSummary;
  let without: readonly string[];
  let onWrite: () => Observable<HttpResponse<unknown>>;
  let onFund: () => Observable<HttpResponse<unknown>>;
  let onAccess: () => Observable<HttpResponse<unknown>>;

  beforeEach(() => {
    calls = [];
    closings = [];
    shown = fund();
    without = [];
    onWrite = () => of(new HttpResponse({ status: 204 }));
    onFund = () => of(new HttpResponse({ body: shown }));
    onAccess = () => of(new HttpResponse({ body: [] }));
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const handle = (req: HttpRequest<unknown>): Observable<HttpResponse<unknown>> => {
      calls.push(req);
      if (req.method !== 'GET') return onWrite();
      if (req.url === `${API}/f1`) return onFund();
      if (req.url === `${API}/f1/documents`) return of(new HttpResponse({ body: DOCUMENTS, headers: new HttpHeaders({ 'X-Total-Count': '45' }) }));
      if (req.url === `${API}/f1/access`) return onAccess();
      if (req.url === `${API}?includeInactive=true`) return of(new HttpResponse({ body: [shown, fund({ id: 'p1', nameAr: 'برنامج أ', balance: 60, parentFundId: 'f1' }), fund({ id: 'p2', nameAr: 'برنامج ب', balance: 0, isActive: false, parentFundId: 'f1' })] }));
      if (req.url === `${API}/f1/changes`) return of(new HttpResponse({ body: CHANGES }));
      return NEVER;
    };
    const has = (p: string) => !without.includes(p);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: CLOSE_PROGRAM, useValue: { open: (program: unknown) => closings.push(program) } },
        { provide: PermissionService, useValue: { has, hasAny: (ps: readonly string[]) => ps.some(has), employeeId: () => 'me' } },
      ],
    });
  });

  const open = async <T>(host: new () => T) => {
    const fixture = TestBed.createComponent(host);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r, 5));
      }
      fixture.detectChanges();
    };
    await settle();
    const by = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const text = (root: Element | null) => root?.textContent?.replace(/[\u200e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim() ?? null;
    const button = (id: string) => by(id)?.querySelector('button') ?? null;
    const click = async (target: HTMLElement | null) => {
      target!.click();
      await settle();
    };
    const tabNames = () => [...el.querySelectorAll('[role="tab"]')].map(text);
    const tab = (name: string) => click([...el.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => text(t) === name) ?? null);
    const settings = () => tab('الإعدادات');
    const type = async (scope: string, value: string) => {
      const input = el.querySelector<HTMLInputElement>(`${scope} input`)!;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
    };
    return { host: fixture.componentInstance, el, settle, by, text, button, click, tabNames, tab, settings, type };
  };
  const asked = (end: string) => calls.filter((c) => c.method === 'GET' && c.url.endsWith(end));
  const writes = () => calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.url, c.body]);

  it.each([['the window', WindowHost], ['the page', PageHost]] as const)('%s: the figures first, then the documents with their effect', async (_, host) => {
    const { el, by, text, tabNames } = await open<unknown>(host);
    expect([...el.querySelectorAll('[data-kpi]')].map((k) => [k.getAttribute('data-kpi'), text(k.querySelector('.ams-kpi__value'))])).toEqual([
      ['balance', '100.00 ج.م.'], ['bank', '120.00 ج.م.'], ['cash', '-20.00 ج.م.'],
    ]);
    expect(text(by('fund-figures'))).toContain('بالسالب، ويغطيه الجزء الآخر');
    expect(text(by('fund-waiting'))).toBe('ينتظر الترحيل: خارج 75.00 ج.م.');
    expect(tabNames()).toEqual(['المستندات', 'الإعدادات']);
    const at = (id: string) => [...el.querySelectorAll('[data-testid]')].indexOf(by(id)!);
    expect(at('fund-figures')).toBeLessThan(at('fund-documents'));
    expect(asked('/documents').map((c) => c.params.toString())).toEqual(['page=0&size=20']);

    const [transfer, waiting] = [...el.querySelectorAll('.fund-doc')];
    expect(text(transfer)).toContain('إلى صندوق المطبخ');
    expect(text(transfer)).toContain('الخزينة ← خزينة المطبخ');
    expect(text(transfer.querySelector('[data-testid="fund-doc-effect"]'))).toMatch(/−60\.00 ?خرج من الصندوق/);
    expect(text(waiting.querySelector('[data-testid="fund-doc-effect"]'))).toBe('ينتظر الترحيل');
  });

  it('a row opens the document over the fund, from the page too, and closing it comes back', async () => {
    for (const host of [WindowHost, PageHost]) {
      calls = [];
      const { el, click } = await open<unknown>(host);
      const windows = () => el.querySelectorAll('[role="dialog"]').length;
      const before = windows();
      await click(el.querySelector<HTMLElement>('[data-testid="fund-doc-open"]'));
      expect(calls.some((c) => c.url === '/api/finance/transactions/d1')).toBe(true);
      expect(windows()).toBe(before + 1);
      await click([...el.querySelectorAll<HTMLElement>('[data-testid="drawer-close"]')].at(-1)!);
      expect(windows()).toBe(before);
      expect(el.querySelectorAll('.fund-doc').length).toBe(2);
      el.remove();
    }
  });

  it('the search goes to the API from its first page, and the pager asks by the API\'s own count', async () => {
    const { el, click, type, settle } = await open(WindowHost);
    await click(el.querySelector<HTMLElement>('[aria-label="الصفحة 3"]'));
    expect(asked('/documents').at(-1)!.params.get('page')).toBe('2');
    await type('.frd-tools__search', ' كهرباء ');
    await new Promise((r) => setTimeout(r, 320));
    await settle();
    expect(asked('/documents').at(-1)!.params.toString()).toBe(new URLSearchParams({ page: '0', size: '20' }).toString() + `&search=${encodeURIComponent('كهرباء')}`);
  });

  it('on a phone it opens three quarters high: its foot and its tabs left no room for the third figure in a half', async () => {
    localStorage.removeItem('ams.win.fund');
    vi.stubGlobal('innerWidth', 390);
    try {
      const { el } = await open(WindowHost);
      expect(el.querySelector<HTMLElement>('[role="dialog"]')!.style.getPropertyValue('--win-h')).toBe('75dvh');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('without Finance.Transactions.View there is no documents tab and no call for them', async () => {
    without = ['Finance.Transactions.View'];
    const { by, tabNames } = await open(WindowHost);
    expect(tabNames()).toEqual([]);
    expect(by('fund-settings')).not.toBeNull();
    expect(asked('/documents')).toEqual([]);
  });

  it('without Funds.Manage and Funds.AssignAccess the settings are read-only, and nothing is asked that is refused', async () => {
    without = ['Finance.Funds.Manage', 'Finance.Funds.AssignAccess', 'Finance.Funds.AllowNegative'];
    shown = fund({ balance: 0, waitingOut: 0, waitingCount: 0 });
    const { by, text, settings } = await open(WindowHost);
    await settings();
    expect(text(by('fund-settings'))).toContain('ملاحظة');
    expect(by('fund-settings')!.querySelectorAll('button, input, textarea').length).toBe(0);
    expect(asked('/access')).toEqual([]);
  });

  it('saves the name and the notes, and a reload of the figures keeps what is being typed', async () => {
    const { host, by, button, click, settings, type } = await open(WindowHost);
    await settings();
    expect(button('fund-save')!.disabled).toBe(true);
    await type('[data-testid="fund-form"]', 'صندوق المدارس');
    onWrite = () => {
      shown = fund({ nameAr: 'صندوق المدارس' });
      return of(new HttpResponse({ status: 204 }));
    };
    await click(button('fund-save'));
    expect(writes()).toEqual([['PUT', `${API}/f1`, { nameAr: 'صندوق المدارس', notes: 'ملاحظة' }]]);
    expect(host.changes).toBe(1);
    expect(by('fund-form')!.querySelector('input')!.value).toBe('صندوق المدارس');
    expect(button('fund-save')!.disabled).toBe(true);
  });

  it('the module is saved at once; a refused pick goes back and says why', async () => {
    const { by, settings, settle, text } = await open(WindowHost);
    await settings();
    const select = () => by('fund-module')!.querySelector('select')!;
    const pick = async (value: string) => {
      select().value = value;
      select().dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
    };
    onWrite = () => {
      shown = fund({ servesModule: 'Needs' });
      return of(new HttpResponse({ status: 204 }));
    };
    await pick('Needs');
    expect(writes()).toEqual([['PUT', `${API}/f1/module`, { module: 'Needs' }]]);
    expect(select().value).toBe('Needs');
    onWrite = () => throwError(() => new HttpErrorResponse({ status: 409, error: { title: 'Finance.FundModuleTaken', status: 409, detail: 'صندوق آخر يخدم هذه الوحدة.' } }));
    await pick('Kitchen');
    expect(text(by('fund-error'))).toBe('صندوق آخر يخدم هذه الوحدة.');
    expect(select().value).toBe('Needs');
    onWrite = () => of(new HttpResponse({ status: 204 }));
    await pick('');
    expect(writes().at(-1)).toEqual(['PUT', `${API}/f1/module`, { module: null }]);
  });

  it('only a holder of Funds.AllowNegative may change it, and the changes are read again', async () => {
    const { by, button, click, settings, text } = await open(WindowHost);
    await settings();
    expect(text(by('fund-negative'))).toContain('غير مسموح');
    expect([...by('fund-changes')!.querySelectorAll('span')].map(text)).toEqual(['سُمح برصيد تحت الصفر', 'أُنشئ الصندوق']);
    expect(text(by('fund-changes'))).toContain('مدير النظام');
    const read = asked('/changes').length;
    await click(button('fund-negative-set'));
    expect(writes()).toEqual([['PUT', `${API}/f1/allow-negative`, { allowNegative: true }]]);
    expect(asked('/changes').length).toBe(read + 1);
    by('fund-settings')!.closest('app-fund-drawer')!.remove();

    without = ['Finance.Funds.AllowNegative'];
    const other = await open(WindowHost);
    await other.settings();
    expect(other.button('fund-negative-set')).toBeNull();
    expect(other.by('fund-negative')).not.toBeNull();
  });

  it('a fund with money says why it can\'t stop and sends nothing; the general fund has no such button', async () => {
    const first = await open(WindowHost);
    await first.settings();
    expect(first.button('fund-stop')!.disabled).toBe(true);
    expect(first.text(first.by('fund-stop-blocked'))).toContain('يتوقف الصندوق حين يصبح رصيده صفرًا');
    await first.click(first.button('fund-stop'));
    expect(writes()).toEqual([]);
    first.el.remove();

    shown = fund({ kind: 'General', isSystem: true, balance: 0 });
    const general = await open(WindowHost);
    await general.settings();
    expect(general.by('fund-stop')).toBeNull();
    expect(general.text(general.by('fund-never-stops'))).toBe('صندوق الخير العام لا يُوقف أبدًا.');
  });

  it('at zero it stops; a refusal of the API shows in the window with the server\'s words', async () => {
    shown = fund({ balance: 0, waitingOut: 0, waitingCount: 0 });
    onWrite = () => throwError(() => new HttpErrorResponse({ status: 409, error: { title: 'Finance.FundNotEmpty', status: 409, detail: 'لا يمكن إيقاف الصندوق إلا ورصيده صفر.' } }));
    const { by, text, button, click, settings } = await open(WindowHost);
    await settings();
    await click(button('fund-stop'));
    expect(writes()).toEqual([['POST', `${API}/f1/status`, { isActive: false }]]);
    expect(text(by('fund-error'))).toBe('لا يمكن إيقاف الصندوق إلا ورصيده صفر.');
    onWrite = () => {
      shown = fund({ balance: 0, waitingOut: 0, waitingCount: 0, isActive: false });
      return of(new HttpResponse({ status: 204 }));
    };
    await click(button('fund-stop'));
    expect(by('fund-error')).toBeNull();
    expect(by('fund-stop')).toBeNull();
    expect(text(button('fund-start'))).toBe('تشغيل الصندوق');
  });

  it('with documents waiting it says how many and asks; one that arrives meanwhile asks too, and nothing stops before the yes', async () => {
    shown = fund({ balance: 0, waitingOut: 0, waitingCount: 2 });
    const { by, text, button, click, settings } = await open(WindowHost);
    await settings();
    await click(button('fund-stop'));
    expect(writes()).toEqual([]);
    expect(text(by('fund-stop-waiting'))).toContain('وعددها 2');
    expect(by('fund-stop-loans')).toBeNull();
    await click(buttonNamed(by('fund-stop-ask')!, 'إلغاء'));
    expect(by('fund-stop-ask')).toBeNull();
    expect(writes()).toEqual([]);
    await click(button('fund-stop'));
    await click(buttonNamed(by('fund-stop-ask')!, 'أوقف الصندوق'));
    expect(writes()).toEqual([['POST', `${API}/f1/status`, { isActive: false, confirmWaiting: true }]]);
    expect(by('fund-stop-ask')).toBeNull();
  });

  it('the API\'s «documents wait» opens the same question', async () => {
    shown = fund({ kind: 'Kitchen', isSystem: true, balance: 0, waitingOut: 0, waitingCount: 0 });
    onWrite = () => throwError(() => new HttpErrorResponse({ status: 409, error: { title: 'Finance.FundHasWaiting', status: 409, detail: '…', waiting: 4 } }));
    const { by, text, button, click, settings } = await open(WindowHost);
    await settings();
    await click(button('fund-stop'));
    expect(writes()).toEqual([['POST', `${API}/f1/status`, { isActive: false }]]);
    expect(text(by('fund-stop-waiting'))).toContain('وعددها 4');
    expect(by('fund-error')).toBeNull();
  });

  it('the loans\' fund says what stops with it; the waiting ones may move instead', async () => {
    shown = fund({ kind: 'Loan', isSystem: true, balance: 0, waitingOut: 0, waitingCount: 1 });
    const { by, text, button, click, settings } = await open(WindowHost);
    await settings();
    await click(button('fund-stop'));
    expect(text(by('fund-stop-loans'))).toContain('يُحصَّل قسط');
    await click(button('fund-stop-move'));
    expect(by('fund-stop-ask')).toBeNull();
    expect(by('change-fund')).not.toBeNull();
    expect(writes()).toEqual([]);
  });

  const buttonNamed = (el: HTMLElement, name: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) ?? null;

  it('closing asks about a typed name or notes, and only then', async () => {
    const { host, el, by, click, settle, settings, tab, type } = await open(WindowHost);
    await settings();
    const close = () => click(by('drawer-close'));
    expect(by('drawer-page-link')).not.toBeNull();
    await type('[data-testid="fund-form"]', 'صندوق المدارس');
    expect(by('drawer-page-link')).toBeNull();
    // A press on a push asks too (association_docs#310).
    expect(TestBed.inject(TypedWork).any()).toBe(true);
    await close();
    expect(host.closes).toBe(0);
    await click(buttonNamed(el, 'متابعة التعديل'));
    expect(host.closes).toBe(0);
    expect(by('fund-form')!.querySelector('input')!.value).toBe('صندوق المدارس');
    // Typed back to what is saved: nothing to lose.
    await type('[data-testid="fund-form"]', 'صندوق التعليم');
    expect(by('drawer-page-link')).not.toBeNull();
    expect(TestBed.inject(TypedWork).any()).toBe(false);
    await close();
    expect(host.closes).toBe(1);

    // The notes, from the other tab too.
    const notes = by('fund-form')!.querySelector('textarea')!;
    notes.value = 'ملاحظة أخرى';
    notes.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    await tab('المستندات');
    await close();
    expect(host.closes).toBe(1);
    await click(buttonNamed(el, 'تجاهل التغييرات'));
    expect(host.closes).toBe(2);
    expect(buttonNamed(el, 'تجاهل التغييرات')).toBeNull();
  });

  it('right after a save nothing is unsaved, though the fund is still being read', async () => {
    const { host, by, button, click, settings, type } = await open(WindowHost);
    await settings();
    await type('[data-testid="fund-form"]', 'صندوق المدارس');
    onFund = () => NEVER;
    await click(button('fund-save'));
    expect(button('fund-save')!.disabled).toBe(true);
    await click(by('drawer-close'));
    expect(host.closes).toBe(1);
  });

  it('removing two people one after the other never gives the first one access again', async () => {
    onAccess = () => of(new HttpResponse({ body: ['a', 'b', 'c'].map(person) }));
    const { by, text, click, settle, settings } = await open(WindowHost);
    await settings();
    const remove = (id: string) => [...by('fund-access')!.querySelectorAll('tbody tr')].find((r) => text(r)!.includes(`EMP-${id}`))?.querySelector('button') ?? null;
    const read = new Subject<HttpResponse<unknown>>();
    onAccess = () => read;
    await click(remove('a'));
    await click(remove('b'));
    expect(writes()).toEqual([['PUT', `${API}/f1/access`, { employeeIds: ['b', 'c'] }]]);
    expect(remove('a')).toBeNull();
    expect(remove('b')!.disabled).toBe(true);

    // The answer is the base of the next change: someone else added «d» meanwhile.
    read.next(new HttpResponse({ body: ['b', 'c', 'd'].map(person) }));
    read.complete();
    await settle();
    expect(remove('b')!.disabled).toBe(false);
    await click(remove('b'));
    expect(writes().at(-1)).toEqual(['PUT', `${API}/f1/access`, { employeeIds: ['c', 'd'] }]);
  });

  it('a list asked for before the save was done is not taken for the new one', async () => {
    onAccess = () => of(new HttpResponse({ body: ['a', 'b'].map(person) }));
    const { by, text, click, settle, settings, tab } = await open(WindowHost);
    await settings();
    const saved = new Subject<HttpResponse<unknown>>();
    const old = new Subject<HttpResponse<unknown>>();
    onWrite = () => saved;
    await click(by('fund-access')!.querySelector('tbody button'));
    // Away and back while the save runs.
    await tab('المستندات');
    onAccess = () => old;
    await settings();
    onAccess = () => of(new HttpResponse({ body: [person('b')] }));
    saved.next(new HttpResponse({ status: 204 }));
    saved.complete();
    await settle();
    old.next(new HttpResponse({ body: ['a', 'b'].map(person) }));
    old.complete();
    await settle();
    const rows = text(by('fund-access')!.querySelector('tbody'));
    expect(rows).not.toContain('EMP-a');
    expect(rows).toContain('EMP-b');
  });

  it('a list that could not be read after a save offers a retry, not the old list', async () => {
    onAccess = () => of(new HttpResponse({ body: ['a', 'b'].map(person) }));
    const { el, by, click, settings } = await open(WindowHost);
    await settings();
    onAccess = () => throwError(() => new HttpErrorResponse({ status: 500 }));
    await click(by('fund-access')!.querySelector('tbody button'));
    expect(by('fund-access')).toBeNull();
    expect(el.querySelector('ams-load-error')).not.toBeNull();
  });

  it('the fund of the programs opens on its pockets, with their money in its figures; a pocket opens over it', async () => {
    shown = fund({ pockets: { count: 1, balance: 60, cashBalance: 60, bankBalance: 0, waitingIn: 0, waitingOut: 0, waitingCount: 0 } });
    const w = await open(WindowHost);
    expect(w.tabNames()).toEqual(['الجيوب', 'المستندات', 'الإعدادات']);
    expect(w.text(w.el)).toContain('160.00');
    const rows = [...w.el.querySelectorAll<HTMLElement>('[data-testid="fund-pockets"] li')];
    expect(rows.map(w.text)).toEqual(['برنامج أ 60.00 ج.م.', 'برنامج ب مغلق 0.00 ج.م.']);
    // The button for the keyboard, and the whole row for the mouse.
    await w.click(rows[0].querySelector('button'));
    expect(calls.filter((c) => c.url === `${API}/p1`)).toHaveLength(1);
    await w.click(rows[1]);
    expect(calls.some((c) => c.url === `${API}/p2`)).toBe(true);
  });

  it('a pocket has no settings and closes with its program; a closed one says so', async () => {
    shown = fund({ parentFundId: 'spo' });
    let w = await open(WindowHost);
    expect([w.tabNames(), w.by('fund-documents') !== null || w.text(w.el)!.includes('TRF_0001')]).toEqual([[], true]);
    expect(w.text(w.el)).toContain('جيب برنامج داخل صندوق الكفالات');
    await w.click(w.button('fund-close-program'));
    expect(closings).toEqual([{ fundId: 'f1' }]);
    shown = fund({ parentFundId: 'spo', isActive: false, balance: 0 });
    w = await open(WindowHost);
    expect([w.by('fund-pocket-closed') !== null, w.button('fund-close-program')]).toEqual([true, null]);
  });

  it('closing a program is not offered without the permission', async () => {
    without = ['Beneficiaries.Sponsorships.Manage'];
    shown = fund({ parentFundId: 'spo' });
    expect((await open(WindowHost)).button('fund-close-program')).toBeNull();
  });
});
