import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { waitingTotal, waitingWork } from '@core/nav/waiting-work';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { HomePage } from './home-page';

const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();

/** The cards of «الرئيسية», as a person sees them. */
describe('HomePage: the module cards', () => {
  let fixture: ComponentFixture<HomePage>;
  let http: HttpTestingController;
  const counts = signal<Readonly<Record<string, number>>>({});
  const failed = signal<readonly string[]>([]);
  const awaited = signal<readonly string[]>([]);
  const askedAgain: string[] = [];

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const cards = (): HTMLElement[] => [...el().querySelectorAll<HTMLElement>('[data-home-card]')];
  const card = (id: string): HTMLElement => el().querySelector<HTMLElement>(`[data-home-card="${id}"]`)!;
  const work = (id: string): HTMLAnchorElement[] => [...card(id).querySelectorAll<HTMLAnchorElement>('[data-work]')];
  const settle = async (): Promise<void> => {
    await new Promise((done) => setTimeout(done));
    fixture.detectChanges();
  };

  async function show(held: readonly string[], waiting: Readonly<Record<string, number>> = {}): Promise<void> {
    counts.set(waiting);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), displayName: () => 'سارة', employeeId: () => 'me' } },
        {
          provide: NavBadgeService,
          useValue: {
            count: (key: string) => counts()[key] ?? null,
            pending: (key: string) => awaited().includes(key) || failed().includes(key),
            failed: (key: string) => failed().includes(key),
            invalidateMany: (keys: readonly string[]) => askedAgain.push(...keys),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    await settle();
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    failed.set([]);
    awaited.set([]);
    askedAgain.length = 0;
  });

  /** The figures of a card: «حصص جاهزة 320». */
  const figures = (id: string): string[] => [...card(id).querySelectorAll('[data-testid="home-figure"]')].map((f) => `${text(f.querySelector('dd'))} ${text(f.querySelector('dt'))}`);
  /** A card's own call: «أكمل ما بدأته» asks some of the same lists for the person's drafts. */
  const asked = (url: string): TestRequest => http.expectOne((r) => r.url === url && !r.params.has('createdByMe'));
  const total = (n: number) => ({ headers: { 'X-Total-Count': String(n) } });

  it('has a card for each module the person may open, and only those', async () => {
    await show(['Inventory.StockEntries.View', 'HR.Employees.View', 'Finance.Reports.View']);
    expect(cards().map((c) => text(c.querySelector('h2')))).toEqual(['المخزون', 'الموارد البشرية']);
  });

  it('lists the work that waits with its count, each row a link to where the work is', async () => {
    await show(['Inventory.StockEntries.View', 'Inventory.PurchaseOrders.View'], { trDoc: 2, openPo: 5 });
    expect(work('inv').map(text)).toEqual(['5 أوامر شراء مفتوحة أوامر الشراء', '2 تحويلات في الطريق المستندات']);
    expect(work('inv').map((a) => a.getAttribute('href'))).toEqual(['/inventory/purchase-orders', '/inventory/documents?tab=st']);
  });

  it('shows the two largest kinds of work, and «الكل» with the number of kinds beyond them, to the module\'s home', async () => {
    const held = ['Inventory.StockEntries.View', 'Inventory.StockCounts.View', 'Inventory.PurchaseOrders.View'];
    await show(held, { dDoc: 9, dSa: 1, trDoc: 2, openPo: 5 });
    expect(work('inv').map((a) => a.getAttribute('data-work'))).toEqual(['dDoc', 'openPo']);
    const all = () => card('inv').querySelector('[data-testid="home-card-all"]');
    expect(text(all())).toBe('الكل (2) في المخزون');
    // This person may not open «نظرة عامة»: the first page they may.
    expect(all()!.getAttribute('href')).toBe('/inventory/documents');
    counts.set({ trDoc: 2, openPo: 5 });
    await settle();
    expect(all()).toBeNull();
    TestBed.resetTestingModule();
    await show([...held, 'Inventory.Dashboard.View'], { dDoc: 9, dSa: 1, trDoc: 2, openPo: 5 });
    expect(all()!.getAttribute('href')).toBe('/inventory');
  });

  it('says «لا شيء مطلوب الآن» on a card with nothing waiting, once its counts are in', async () => {
    awaited.set(['trDoc']);
    await show(['Inventory.StockEntries.View', 'HR.Employees.View']);
    expect(text(card('inv'))).not.toContain('لا شيء مطلوب الآن');
    expect(text(card('hr'))).toContain('لا شيء مطلوب الآن');
    awaited.set([]);
    await settle();
    expect(text(card('inv'))).toContain('لا شيء مطلوب الآن');
  });

  describe('the two figures of a card', () => {
    it('the kitchen: the servings ready now and today\'s production lines', async () => {
      await show(['Kitchen.Production.View']);
      expect(figures('kit')).toEqual(['— حصص جاهزة', '— بنود إنتاج اليوم']);
      const home = asked('/api/kitchen/home');
      const day = home.request.params.get('from');
      expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(home.request.params.get('to')).toBe(day);
      home.flush({ readyMeals: { servingsOnHand: 1320 } });
      const lines = http.expectOne((r) => r.url === '/api/kitchen/production-lines' && r.params.get('from') === day && r.params.get('to') === day);
      lines.flush([{}], total(3));
      await settle();
      expect(figures('kit')).toEqual(['1,320 حصص جاهزة', '3 بنود إنتاج اليوم']);
    });

    it('the kitchen: the servings from the meal batches for a person who may read only those', async () => {
      await show(['Kitchen.Stock.View']);
      const batches = asked('/api/kitchen/meal-batches');
      expect(batches.request.params.get('status')).toBe('Available');
      batches.flush([{ remaining: 300 }, { remaining: 20 }]);
      await settle();
      expect(figures('kit')).toEqual(['320 حصص جاهزة', '— بنود إنتاج اليوم']);
    });

    it('families: the active families, and the sponsorships in force without the suspended ones', async () => {
      await show(['Inventory.Beneficiaries.View', 'Beneficiaries.Sponsorships.View']);
      asked('/api/families/facets').flush({ total: 500, facets: { status: { Active: 418, Waiting: 82 } } });
      asked('/api/spn/dashboard').flush({ sponsorships: 3, rows: [{ status: 'Active' }, { status: 'Suspended' }, { status: 'Active' }] });
      await settle();
      expect(figures('bensup')).toEqual(['418 أسر نشطة', '2 كفالات سارية']);
    });

    it('finance: today\'s transactions and the loans in progress', async () => {
      await show(['Finance.Transactions.View', 'Finance.Loans.View']);
      const today = http.expectOne((r) => r.url === '/api/finance/transactions' && r.params.has('from'));
      expect(today.request.params.get('to')).toBe(today.request.params.get('from'));
      today.flush({ items: [], totalCount: 9, page: 1, pageSize: 1 });
      const loans = asked('/api/finance/loans');
      expect(loans.request.params.get('lifecycle')).toBe('Active');
      loans.flush([{}], total(14));
      await settle();
      expect(figures('fin')).toEqual(['9 حركات اليوم', '14 قروض مفتوحة']);
    });

    it('the inventory: from the counts of the menu, with no call of its own', async () => {
      await show(['Inventory.StockEntries.View', 'Inventory.PurchaseOrders.View'], { trDoc: 2, openPo: 0 });
      expect(figures('inv')).toEqual(['2 تحويلات في الطريق', '0 أوامر شراء مفتوحة']);
    });

    it('people: the active employees and the departments', async () => {
      await show(['HR.Employees.View', 'HR.Departments.View']);
      const employees = asked('/api/employees');
      expect(employees.request.params.get('status')).toBe('Active');
      employees.flush({ items: [{}], totalCount: 36 });
      asked('/api/departments').flush([{}, {}, {}, {}, {}, {}, {}]);
      await settle();
      expect(figures('hr')).toEqual(['36 موظفون نشطون', '7 الأقسام']);
    });

    it('shows «—», never 0, for a figure that is not sent, or not this person\'s to see', async () => {
      await show(['Finance.Loans.View', 'Inventory.Beneficiaries.View', 'HR.Employees.View', 'Inventory.StockEntries.View']);
      asked('/api/finance/loans').flush([{}]);
      asked('/api/families/facets').flush({ total: 0, facets: {} });
      asked('/api/employees').flush({ items: [], totalCount: null });
      await settle();
      expect(figures('fin')).toEqual(['— حركات اليوم', '— قروض مفتوحة']);
      expect(figures('bensup')).toEqual(['— أسر نشطة', '— كفالات سارية']);
      expect(figures('hr')).toEqual(['— موظفون نشطون', '— الأقسام']);
      expect(figures('inv')).toEqual(['— تحويلات في الطريق', '— أوامر شراء مفتوحة']);
      expect(el().querySelector('[role="alert"]')).toBeNull();
    });

    it('a figure that is refused fails its card like any other failure: the call and its gate disagree', async () => {
      await show(['Inventory.Beneficiaries.View', 'Beneficiaries.Sponsorships.View']);
      asked('/api/families/facets').flush({ total: 1, facets: { status: { Active: 1 } } });
      asked('/api/spn/dashboard').flush(null, { status: 403, statusText: 'x' });
      await settle();
      expect(el().querySelector('[data-home-card="bensup"] [data-testid="load-retry"]')).not.toBeNull();
    });

    it('does not ask again when the counts are refreshed', async () => {
      await show(['Beneficiaries.Sponsorships.View', 'Inventory.Beneficiaries.View'], { needsNow: 1 });
      asked('/api/families/facets').flush({ total: 1, facets: { status: { Active: 1 } } });
      asked('/api/spn/dashboard').flush({ rows: [{ status: 'Active' }] });
      await settle();
      counts.set({ needsNow: 2 });
      await settle();
      expect(text(work('bensup')[0])).toContain('2 احتياجات');
      http.expectNone('/api/spn/dashboard');
      http.expectNone('/api/families/facets');
    });
  });

  describe('in a window with room for one row of each card', () => {
    const oneRow = async (): Promise<void> => {
      (fixture.debugElement.query(By.directive(AmsPageFrame)).componentInstance as AmsPageFrame).shownRows.set(1);
      await settle();
    };

    it('«الكل» counts the kind that is hidden', async () => {
      await show(['Inventory.StockEntries.View', 'Inventory.PurchaseOrders.View'], { trDoc: 2, openPo: 5 });
      expect(card('inv').querySelector('[data-testid="home-card-all"]')).toBeNull();
      await oneRow();
      expect(text(card('inv').querySelector('[data-testid="home-card-all"]'))).toBe('الكل (1) في المخزون');
    });

    it('«عرض الكل» of the activity shows every row, and gives the list the focus', async () => {
      await show(['HR.Employees.View']);
      const all = () => el().querySelector<HTMLButtonElement>('[data-testid="home-activity-all"] button');
      const done = { actorNameAr: 'سارة', textAr: 'سجّل إيراد', link: '/finance/transactions?open=t1' };
      http.expectOne((r) => r.url === '/api/activity').flush([1, 2, 3].map((d) => ({ ...done, atUtc: `2026-12-2${d}T09:00:00Z` })));
      await settle();
      expect(all()).toBeNull();
      await oneRow();
      document.body.append(el());
      all()!.click();
      expect(document.activeElement).toBe(el().querySelector('[data-testid="home-activity"] ul'));
      await settle();
      expect(all()).toBeNull();
      el().remove();
    });
  });

  describe('a card that fails', () => {
    const alertOf = (id: string) => card(id).querySelector('[role="alert"]');
    const retry = (id: string) => card(id).querySelector<HTMLButtonElement>('[data-testid="load-retry"] button')!;

    it('says so with «إعادة المحاولة» in that card only, keeps its work, and asks again only for itself', async () => {
      await show(['HR.Employees.View', 'Finance.Loans.View'], { lnLate: 3 });
      asked('/api/finance/loans').flush(null, { status: 500, statusText: 'x' });
      asked('/api/employees').flush({ items: [], totalCount: 36 });
      await settle();
      expect(text(retry('fin'))).toBe('إعادة المحاولة');
      expect(work('fin')).toHaveLength(1);
      expect(alertOf('hr')).toBeNull();
      expect(figures('hr')[0]).toBe('36 موظفون نشطون');
      retry('fin').click();
      await settle();
      http.expectNone('/api/employees');
      asked('/api/finance/loans').flush([{}], total(14));
      await settle();
      expect(alertOf('fin')).toBeNull();
      expect(figures('fin')[1]).toBe('14 قروض مفتوحة');
      expect(askedAgain).toEqual([]);
    });

    it('does not call a card calm when one of its counts failed, and asks for that count again', async () => {
      failed.set(['trDoc']);
      await show(['Inventory.StockEntries.View', 'HR.Employees.View']);
      expect(text(card('inv'))).not.toContain('لا شيء مطلوب الآن');
      expect(text(card('hr'))).toContain('لا شيء مطلوب الآن');
      expect(alertOf('hr')).toBeNull();
      retry('inv').click();
      expect(askedAgain).toEqual(['trDoc']);
      failed.set([]);
      await settle();
      expect(alertOf('inv')).toBeNull();
      expect(text(card('inv'))).toContain('لا شيء مطلوب الآن');
    });
  });

  describe('the page as a whole', () => {
    const line = () => text(el().querySelector('[data-testid="home-waiting"]'));

    it('says the same total as the menu and the bell, which the cards add up to', async () => {
      const held = ['Inventory.StockEntries.View', 'Inventory.StockCounts.View', 'Finance.Transactions.View'];
      const waiting = { dDoc: 9, dSa: 4, fRev: 6 };
      await show(held, waiting);
      const bell = waitingTotal(waitingWork((p) => held.includes(p), (key) => (waiting as Record<string, number>)[key] ?? null));
      expect(bell).toBe(15);
      const onCards = [...el().querySelectorAll('[data-work] .num')].reduce((sum, e) => sum + Number(text(e)), 0);
      expect(onCards).toBe(bell);
      expect(line()).toBe('15 أمرًا ينتظر إجراءً منك');
    });

    it('says «لا شيء مطلوب منك الآن» when nothing waits anywhere', async () => {
      await show(['Inventory.StockEntries.View', 'Finance.Transactions.View']);
      expect(line()).toBe('لا شيء مطلوب منك الآن');
    });
  });

  describe('on a phone', () => {
    const phone = () =>
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('560'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));

    it('lists only the modules with work waiting, without their figures', async () => {
      phone();
      await show(['Inventory.StockEntries.View', 'HR.Employees.View', 'Finance.Loans.View'], { trDoc: 2 });
      expect(cards().map((c) => c.getAttribute('data-home-card'))).toEqual(['inv']);
      expect(figures('inv')).toEqual([]);
      http.expectNone('/api/employees');
    });

    it('still says that nothing waits when no module has any', async () => {
      phone();
      await show(['Inventory.StockEntries.View', 'HR.Employees.View']);
      expect(cards()).toEqual([]);
      expect(text(el().querySelector('[data-testid="home-waiting"]'))).toBe('لا شيء مطلوب منك الآن');
    });

    it('keeps a module whose count failed, so that it can be asked for again', async () => {
      phone();
      failed.set(['trDoc']);
      await show(['Inventory.StockEntries.View', 'HR.Employees.View']);
      expect(cards().map((c) => c.getAttribute('data-home-card'))).toEqual(['inv']);
      expect(text(card('inv').querySelector('[data-testid="load-retry"]'))).toBe('إعادة المحاولة');
    });
  });

  describe('«آخر النشاط»', () => {
    const activity = () => el().querySelector('[data-testid="home-activity"]');
    const feed = () => http.expectOne((r) => r.url === '/api/activity');

    it('shows the last three things done, each a link to its record', async () => {
      await show(['Finance.Transactions.View']);
      const req = feed();
      expect(req.request.params.get('take')).toBe('3');
      req.flush([
        { atUtc: '2026-12-24T08:42:00Z', actorNameAr: 'منى علي', textAr: 'سجّل مصروف كهرباء', link: '/finance/transactions?tab=register&open=t1' },
        { atUtc: '2026-12-23T22:30:00Z', actorNameAr: null, textAr: 'رحّل النظام حركة', link: '/finance/transactions?tab=register&open=t2' },
        { atUtc: '2026-12-23T09:00:00Z', actorNameAr: 'سارة', textAr: 'سجّل إيراد', link: '/finance/transactions?tab=register&open=t3' },
      ]);
      await settle();
      expect(text(activity()!.querySelector('h2'))).toBe('آخر النشاط');
      expect([...activity()!.querySelectorAll('li')].map(text)).toEqual([
        'سجّل مصروف كهرباء منى علي · 24/12/2026 10:42',
        'رحّل النظام حركة النظام · 24/12/2026 00:30',
        'سجّل إيراد سارة · 23/12/2026 11:00',
      ]);
      expect(activity()!.querySelector('a')!.getAttribute('href')).toBe('/finance/transactions?tab=register&open=t1');
    });

    it('says plainly that there is none', async () => {
      await show(['HR.Employees.View']);
      feed().flush([]);
      await settle();
      expect(text(activity())).toContain('لا نشاط حديث في نطاقك.');
      expect(activity()!.querySelector('[role="alert"]')).toBeNull();
    });

    it('shows a failure as a failure, and asks again', async () => {
      await show(['HR.Employees.View']);
      feed().flush(null, { status: 500, statusText: 'x' });
      await settle();
      expect(text(activity())).not.toContain('لا نشاط');
      expect(text(activity()!.querySelector('[role="alert"]'))).toContain('تعذّر تحميل آخر النشاط.');
      activity()!.querySelector<HTMLButtonElement>('[data-testid="load-retry"] button')!.click();
      await settle();
      feed().flush([]);
      await settle();
      expect(text(activity())).toContain('لا نشاط حديث في نطاقك.');
    });
  });
});
