import { HttpHeaders, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import type { SponsorListItem } from '@data/sponsors/sponsors-api.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { SponsorProfilePage } from '../profile/sponsor-profile-page';
import { SponsorsListPage } from './sponsors-list';

@Component({ selector: 'app-elsewhere', template: 'صفحة أخرى' })
class Elsewhere {}

const OFFICER = ['Beneficiaries.Sponsorships.View', 'Beneficiaries.Sponsorships.Manage', 'Beneficiaries.SponsorPayments.Record', 'Inventory.Suppliers.View', 'Inventory.Suppliers.Create', 'Kitchen.Production.View'];
const STOREKEEPER = ['Inventory.Suppliers.View'];

const sponsor = (id: string, nameAr: string, over: Partial<SponsorListItem> = {}): SponsorListItem => ({
  id, nameAr, supplierType: 'DonorIndividual', phone: null, email: null, contactPerson: null, isActive: true, createdAtUtc: '2026-01-01T09:00:00Z', activeSponsorships: 1,
  monthlyCommitment: 1200, requiredThisMonth: 1200, paidThisMonth: 0, remainingThisMonth: 1200, lateEarlierMonths: 0, totalDue: 1200, advance: 0, lastPaymentDate: '2026-11-26',
  isLate: false, sponsorsKitchen: false, ...over,
});
/** The first owes for earlier months, the second for this one; the third is stopped and owes nothing. */
const SPONSORS: readonly SponsorListItem[] = [
  sponsor('noor', 'مؤسسة نور الخير', {
    supplierType: 'DonorOrganisation', contactPerson: 'هالة عبد المنعم', phone: '01020000000', email: 'noor@example.org', monthlyCommitment: 18000, requiredThisMonth: 18000,
    remainingThisMonth: 18000, lateEarlierMonths: 36000, totalDue: 54000, lastPaymentDate: '2026-09-26', isLate: true, sponsorsKitchen: true,
  }),
  sponsor('tarek', 'طارق عبد العزيز', { advance: 300 }),
  sponsor('emad', 'عماد نصر', { isActive: false, activeSponsorships: 0, monthlyCommitment: 0, requiredThisMonth: 0, remainingThisMonth: 0, totalDue: 0, lastPaymentDate: null }),
];
const HIDDEN: Partial<SponsorListItem> = {
  activeSponsorships: null, monthlyCommitment: null, requiredThisMonth: null, paidThisMonth: null, remainingThisMonth: null, lateEarlierMonths: null, totalDue: null, advance: null,
  lastPaymentDate: null, isLate: null, sponsorsKitchen: null,
};
const FACETS = {
  total: 22,
  facets: { supplierType: { DonorIndividual: 15, DonorOrganisation: 7 }, active: { active: 20, inactive: 2 }, money: { late: 5, dueThisMonth: 11, advance: 3 }, kitchen: { yes: 4 } },
};

const sponsorship = (id: string, nameAr: string, status: string, activeFamilies: number) => ({
  id, number: `SPN_${id}`, type: 'Direct', nameAr, fundId: 'f1', fundNameAr: null, status, startDate: '2026-01-01', endDate: null, targetFamilies: null, activeFamilies, activeNeeds: 1,
  activeMembers: 1, sponsorsAr: null,
});
const SPONSORSHIPS = [sponsorship('000001', 'كفالة أسر شهرية', 'Active', 3), sponsorship('000002', 'مصروفات دراسية', 'Closed', 0)];
const payment = (id: string, paidOn: string, status: string) => ({
  id, number: `PAY_${id}`, sponsorshipId: '000001', sponsorshipNumber: 'SPN_000001', sponsorshipNameAr: 'كفالة أسر شهرية', memberId: 'm1', supplierId: 'noor', supplierNameAr: null, fundId: 'f1',
  fundNameAr: null, amount: 18000, paidOn, status, reference: null, notes: null, recordedBy: 'e1', recordedAtUtc: `${paidOn}T09:00:00Z`, decidedBy: null, decidedAtUtc: null, decisionNote: null,
  canDecide: false,
});
const PAYMENTS = [payment('2', '2026-10-26', 'Pending'), payment('1', '2026-09-26', 'Approved')];

const TYPES = [['DonorIndividual', 'متبرع فرد'], ['Government', 'جهة حكومية']].map(([code, nameAr], i) => ({ id: code, code, nameAr, sortOrder: i, isActive: true, supplierCount: 1, allowedFor: ['Sponsorship'] }));

type Answer = { readonly body: object; readonly total?: number } | { readonly status: number };

/** «الكفلاء» through the real page, router and HTTP client; only the wire is answered here. */
describe('«الكفلاء»', () => {
  let harness: RouterTestingHarness;
  let held: readonly string[];
  /** Every read so far, as `/api/… {query}`. */
  let calls: string[];
  /** A test's own answer to an address, before the usual one. */
  let answers: Record<string, (query: string) => Answer>;

  const root = (): HTMLElement => harness.routeNativeElement!;
  const all = (selector: string, within: Element = root()): HTMLElement[] => [...within.querySelectorAll<HTMLElement>(selector)];
  const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/[\u200e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const url = (): string => decodeURIComponent(TestBed.inject(Router).url);

  const usual = (path: string): Answer => {
    const sees = held.includes('Beneficiaries.Sponsorships.View');
    const row = (s: SponsorListItem): SponsorListItem => (sees ? s : { ...s, ...HIDDEN });
    const { money, kitchen, ...facets } = FACETS.facets;
    if (path === '/api/spn/sponsors') return { body: SPONSORS.map(row), total: 22 };
    if (path === '/api/spn/sponsors/facets') return { body: { total: 22, facets: { ...facets, ...(sees ? { money } : {}), ...(held.includes('Kitchen.Production.View') ? { kitchen } : {}) } } };
    if (path === '/api/spn/sponsorships') return { body: SPONSORSHIPS, total: 2 };
    if (path === '/api/spn/payments') return { body: PAYMENTS, total: 2 };
    if (path === '/api/suppliers/types') return { body: TYPES };
    if (path === '/api/suppliers') return { body: { id: 'made' } };
    if (path === '/api/spn/sponsors/made') return { body: sponsor('made', 'سعاد مصطفى') };
    const one = SPONSORS.find((s) => path === `/api/spn/sponsors/${s.id}`);
    return one ? { body: row(one) } : { status: 404 };
  };
  /** The filters of a read, without its page. */
  const filtersOf = (query: string): string => query.replace(/&?(page|pageSize)=\d+/g, '');
  const serve = (): void => {
    for (const request of TestBed.inject(HttpTestingController).match(() => true)) {
      if (request.cancelled) continue;
      const query = request.request.params.toString();
      const path = request.request.url;
      calls.push(`${request.request.method} ${path}${query ? '?' + decodeURIComponent(query) : ''}`);
      const answer = answers[path]?.(filtersOf(decodeURIComponent(query))) ?? usual(path);
      if ('status' in answer) request.flush({ detail: 'تعذّر' }, { status: answer.status, statusText: 'x' });
      else request.flush(structuredClone(answer.body), { headers: new HttpHeaders(answer.total === undefined ? {} : { 'X-Total-Count': String(answer.total) }) });
    }
  };
  /** Waits for what the check asks for, as a person waits for it. */
  const until = (check: () => void): Promise<void> =>
    vi.waitFor(
      () => {
        harness.detectChanges();
        serve();
        harness.detectChanges();
        check();
      },
      { timeout: 4000, interval: 15 },
    );

  beforeEach(() => {
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    sessionStorage.clear();
    calls = [];
    answers = {};
  });
  afterEach(() => TestBed.resetTestingModule());

  async function open(permissions: readonly string[], at = ''): Promise<void> {
    held = permissions;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'sponsors', component: SponsorsListPage }, { path: 'sponsors/:id', component: SponsorProfilePage }, { path: '**', component: Elsewhere }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: PermissionService, useValue: { has: (p: string) => permissions.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => permissions.includes(p)) } },
      ],
    });
    harness = await RouterTestingHarness.create(`/sponsors${at}`);
  }
  const names = (): string[] => all('[data-testid="sponsors-table"] .ams-row__name').map(words);
  const shown = (): Promise<void> => until(() => expect(names()).toHaveLength(3));
  const lists = (): string[] => all('.ams-list__pick').map(words);
  const chosen = (): string[] => all('.ams-list__pick.is-on').map(words);
  const press = (text: string, within: Element = root()): void => {
    const button = all('button', within).find((b) => words(b) === text);
    if (!button) throw new Error(`no button «${text}» in ${all('button', within).map(words).join(' | ')}`);
    button.click();
  };
  const listReads = (): string[] => calls.filter((c) => c.startsWith('GET /api/spn/sponsors?')).map((c) => filtersOf(c.split('?')[1]));

  describe('the list', () => {
    it('leads with the ready lists, each with its count, over one row for each sponsor', async () => {
      await open(OFFICER);
      await shown();
      expect(words(root().querySelector('h1'))).toBe('الكفلاء');
      expect(lists()).toEqual(['الكل 22', 'متأخرات 5', 'مطلوب هذا الشهر 11', 'لهم رصيد 3', 'يرعون المطبخ 4', 'غير نشط 2']);
      expect(chosen()).toEqual(['الكل 22']);
      expect(names()).toEqual(['مؤسسة نور الخير', 'طارق عبد العزيز', 'عماد نصر']);
      expect(all('ams-kpi-row')).toEqual([]);
    });

    it('a row says who it is, the state, the month, what is due, the balance and the last payment', async () => {
      await open(OFFICER);
      await shown();
      expect(all('[data-testid="sponsors-table"] thead th').map(words)).toEqual(['الكفيل', 'الحالة', 'الالتزام الشهري', 'المستحق الآن', 'الرصيد', 'آخر دفعة', 'التواصل']);
      const cells = (id: string): string[] => all(`[data-row-id="${id}"] > *`).map(words);
      expect(cells('noor').slice(0, 6)).toEqual(['مؤسسة نور الخيرمتبرع مؤسسي · هالة عبد المنعم', 'متأخر', '18,000.00 ج.م.', '54,000.00 ج.م.', '0.00 ج.م.', '26/09/2026']);
      expect(cells('emad').slice(0, 6)).toEqual(['عماد نصرمتبرع فرد', 'غير نشط', '0.00 ج.م.', '0.00 ج.م.', '0.00 ج.م.', '—']);
      expect(all('[data-row-id="noor"] a').map((a) => a.getAttribute('href'))).toEqual(['tel:01020000000', 'https://wa.me/201020000000', 'mailto:noor@example.org']);
    });

    it.each([
      ['متأخرات 5', 'f.money=late', 'money=late'],
      ['مطلوب هذا الشهر 11', 'f.money=dueThisMonth', 'money=dueThisMonth'],
      ['لهم رصيد 3', 'f.money=advance', 'money=advance'],
      ['يرعون المطبخ 4', 'f.kitchen=yes', 'kitchen=yes'],
      ['غير نشط 2', 'f.active=inactive', 'active=inactive'],
    ])('«%s» asks for its own rows and is the only one chosen; it is no filter of «تصفية»', async (list, address, asked) => {
      await open(OFFICER);
      await shown();
      press(list);
      await until(() => expect(listReads().at(-1)).toBe(asked));
      expect(url()).toBe(`/sponsors?${address}`);
      await until(() => expect(chosen()).toEqual([list]));
      expect(words(root().querySelector('[data-testid="filters-open"]'))).toBe('تصفية');
      expect(all('.ams-chip')).toEqual([]);
      press('الكل 22');
      await until(() => expect(listReads().at(-1)).toBe(''));
      expect(url()).toBe('/sponsors');
    });

    it('one ready list at a time: another one takes its place', async () => {
      await open(OFFICER, '?f.money=late');
      await shown();
      expect(chosen()).toEqual(['متأخرات 5']);
      press('غير نشط 2');
      await until(() => expect(listReads().at(-1)).toBe('active=inactive'));
      expect(url()).toBe('/sponsors?f.active=inactive');
    });

    describe('on «متأخرات», with «يرعى المطبخ» from «تصفية»', () => {
      const summary = (): string => words(root().querySelector('[data-testid="sponsors-count"]'));
      beforeEach(async () => {
        const rows: Record<string, number> = { 'money=late&kitchen=yes': 2, 'money=dueThisMonth&kitchen=yes': 3, 'kitchen=yes&active=inactive': 1, 'kitchen=yes': 4 };
        const sorted = (query: string): string => ['money', 'kitchen', 'active'].map((k) => query.split('&').find((p) => p.startsWith(`${k}=`))).filter(Boolean).join('&');
        answers['/api/spn/sponsors'] = (query) => ({ body: SPONSORS, total: rows[sorted(query)] ?? 22 });
        answers['/api/spn/sponsors/facets'] = (query) =>
          query === 'kitchen=yes' ? { body: { total: 4, facets: { active: { active: 3, inactive: 1 }, money: { late: 2, dueThisMonth: 3, advance: 0 }, kitchen: { yes: 4 } } } } : { body: FACETS };
        await open(OFFICER, '?f.money=late&f.kitchen=yes');
        await until(() => expect(summary()).toBe('2 كفيل'));
      });

      it.each([
        ['الكل 4', '4 كفيل', '/sponsors?f.kitchen=yes'],
        ['مطلوب هذا الشهر 3', '3 كفيل', '/sponsors?f.kitchen=yes&f.money=dueThisMonth'],
        ['غير نشط 1', '1 كفيل', '/sponsors?f.kitchen=yes&f.active=inactive'],
      ])('«%s» keeps the filter, and shows as many as its count said', async (list, count, address) => {
        expect(chosen()).toEqual(['متأخرات 2']);
        expect(all('.ams-chip').map(words)).toEqual(['رعاية المطبخ:يرعى المطبخ']);
        press(list);
        await until(() => expect(summary()).toBe(count));
        expect(new URL(url(), 'http://x').searchParams.size).toBe(new URL(address, 'http://x').searchParams.size);
        for (const [key, value] of new URL(address, 'http://x').searchParams) expect(new URL(url(), 'http://x').searchParams.get(key), key).toBe(value);
        // The one pressed is the one on, and the filter is still seen to be one.
        await until(() => expect(chosen()).toEqual([list]));
        expect(all('.ams-chip').map(words)).toEqual(['رعاية المطبخ:يرعى المطبخ']);
      });
    });

    it('a ready list takes the place of a filter of its own group', async () => {
      await open(OFFICER, '?f.money=late,dueThisMonth&f.active=active');
      await shown();
      expect(chosen()).toEqual(['الكل 22']);
      press('لهم رصيد 3');
      await until(() => expect(listReads().at(-1)).toBe('money=advance&active=active'));
    });

    it('a filter stays while the ready list changes, shows as a chip, and narrows every count', async () => {
      await open(OFFICER, '?f.money=late&f.supplierType=Government');
      await shown();
      expect(chosen()).toEqual(['متأخرات 5']);
      expect(words(root().querySelector('[data-testid="filters-open"]'))).toBe('تصفية1');
      await until(() => expect(all('.ams-chip').map(words)).toEqual(['نوع الكفيل:جهة حكومية']));
      // The counts say what each list would show: the filter with it, the chosen list without it.
      expect(calls).toContain('GET /api/spn/sponsors/facets?types=Government');
      press('يرعون المطبخ 4');
      await until(() => expect(listReads().at(-1)).toBe('types=Government&kitchen=yes'));
      press('مسح الكل');
      await until(() => expect(listReads().at(-1)).toBe('kitchen=yes'));
    });

    it('who may not see money: no list of it, no column, no amount, and nothing asked about it', async () => {
      await open(STOREKEEPER, '?f.money=late');
      await shown();
      expect(lists()).toEqual(['الكل 22', 'غير نشط 2']);
      expect(chosen()).toEqual(['الكل 22']);
      expect(all('[data-testid="sponsors-table"] thead th').map(words)).toEqual(['الكفيل', 'الحالة', 'التواصل']);
      expect(words(root())).not.toContain('ج.م.');
      expect(calls.filter((c) => c.includes('money'))).toEqual([]);
    });

    it('two kinds of sponsor go as the one list the API reads', async () => {
      await open(OFFICER, '?f.supplierType=Government,Other');
      await shown();
      expect(listReads().at(-1)).toBe('types=Government,Other');
    });

    it('who may not see the kitchen: no list of it, and an address that asks for one shows everybody', async () => {
      await open(OFFICER.filter((p) => p !== 'Kitchen.Production.View'), '?f.kitchen=yes');
      await shown();
      expect(lists()).toEqual(['الكل 22', 'متأخرات 5', 'مطلوب هذا الشهر 11', 'لهم رصيد 3', 'غير نشط 2']);
      expect(chosen()).toEqual(['الكل 22']);
      expect(calls.filter((c) => c.includes('kitchen'))).toEqual([]);
    });

    it('an amount is red when the sponsor is late, for this month too, and only then', async () => {
      const late = sponsor('hany', 'هاني فؤاد', { isLate: true });
      answers['/api/spn/sponsors'] = () => ({ body: [late, SPONSORS[1], { ...late, id: 'stopped', isActive: false }], total: 3 });
      await open(OFFICER);
      await shown();
      expect(all('[data-testid="sponsors-table"] .neg').map((e) => e.closest('[data-row-id]')!.getAttribute('data-row-id'))).toEqual(['hany', 'stopped']);
      expect(all('[data-row-id] ams-pill').map(words)).toEqual(['متأخر', 'نشط', 'متأخر']);
    });

    it('who may not add a sponsor: no button, no form at ?new=1, and nothing read for one', async () => {
      await open(STOREKEEPER, '?new=1');
      await shown();
      await until(() => expect(url()).toBe('/sponsors'));
      expect(words(root())).not.toContain('كفيل جديد');
      expect(calls.filter((c) => c.includes('/api/suppliers'))).toEqual([]);
    });

    it('a list that fails says so, and one press asks again', async () => {
      let broken = true;
      answers['/api/spn/sponsors'] = () => (broken ? { status: 500 } : { body: SPONSORS, total: 22 });
      await open(OFFICER);
      await until(() => expect(words(root().querySelector('[data-testid="sponsors-error"]'))).toContain('تعذّر تحميل الكفلاء.'));
      broken = false;
      press('إعادة المحاولة');
      await shown();
    });

    it('with nobody yet, it says so', async () => {
      answers['/api/spn/sponsors'] = () => ({ body: [], total: 0 });
      await open(OFFICER);
      await until(() => expect(words(root().querySelector('[data-testid="sponsors-none"]'))).toBe('لا يوجد كفلاء بعد.'));
    });
  });

  describe("a sponsor's side window", () => {
    const window_ = (): HTMLElement => root().querySelector<HTMLElement>('[role="dialog"]')!;
    const title = (): string => words(root().querySelector('[role="dialog"] h2'));
    const part = (id: string): HTMLElement | null => root().querySelector<HTMLElement>(`[role="dialog"] [data-testid="${id}"]`);
    const buttons = (): string[] => all('.ams-drawer__foot button', window_()).map(words);
    const asked = (path: string): string[] => calls.filter((c) => c.startsWith(`GET ${path}`));
    const pressRow = (id: string): void => root().querySelector<HTMLElement>(`[data-row-id="${id}"]`)!.click();

    it('a row opens it, at its own address; closing it leaves the list as it was', async () => {
      await open(OFFICER, '?f.money=late');
      await shown();
      pressRow('noor');
      await until(() => expect(url()).toBe('/sponsors?f.money=late&open=noor'));
      expect(title()).toBe('مؤسسة نور الخير');
      window_().querySelector<HTMLElement>('[aria-label="إغلاق"]')!.click();
      await until(() => expect(url()).toBe('/sponsors?f.money=late'));
      expect(window_()).toBeNull();
    });

    it('its address opens it, for a sponsor on no page of the list too', async () => {
      answers['/api/spn/sponsors/far'] = () => ({ body: sponsor('far', 'ليلى فاروق') });
      await open(OFFICER, '?open=far');
      await until(() => expect(title()).toBe('ليلى فاروق'));
    });

    it('says who it is, how to reach them, and what is due', async () => {
      await open(OFFICER, '?open=noor');
      await until(() => expect(part('sponsor-due')).not.toBeNull());
      expect(all('[data-testid="drawer-chips"] ams-pill', window_()).map(words)).toEqual(['متأخر', 'يرعى المطبخ']);
      expect(words(part('drawer-meta'))).toBe('متبرع مؤسسي · مسؤول التواصل: هالة عبد المنعم');
      expect(all('.ams-drawer__body ams-contact-links a', window_()).map(words)).toEqual(['اتصال', 'واتساب', 'بريد']);
      expect(all('dt, dd', part('sponsor-due')!).map(words)).toEqual([
        'المستحق الآن', '54,000.00 ج.م.', 'متبقٍ هذا الشهر', '18,000.00 ج.م.', 'متأخرات سابقة', '36,000.00 ج.م.', 'الرصيد', '0.00 ج.م.',
      ]);
      expect(part('sponsor-due')!.classList).toContain('is-late');
    });

    it('what is due this month is not shown as late before its grace ends, and is after', async () => {
      await open(OFFICER, '?open=tarek');
      await until(() => expect(part('sponsor-due')).not.toBeNull());
      expect(part('sponsor-due')!.classList).not.toContain('is-late');
      TestBed.resetTestingModule();
      answers['/api/spn/sponsors/hany'] = () => ({ body: sponsor('hany', 'هاني فؤاد', { isLate: true }) });
      await open(OFFICER, '?open=hany');
      await until(() => expect(part('sponsor-due')).not.toBeNull());
      expect(part('sponsor-due')!.classList).toContain('is-late');
    });

    it('lists the sponsorships, each opening its own record, and the last payments', async () => {
      await open(OFFICER, '?open=noor');
      await until(() => expect(all('[data-testid="sponsor-window-payments"] li', window_())).toHaveLength(2));
      expect(all('[data-testid="sponsor-window-sponsorships"] a', window_()).map((a) => [words(a), a.getAttribute('href')])).toEqual([
        ['كفالة أسر شهريةSPN_000001 · 3 أسرنشطة', '/sponsorships?tab=sponsorships&open=000001'],
        ['مصروفات دراسيةSPN_000002 · بلا أسرمغلقة', '/sponsorships?tab=sponsorships&open=000002'],
      ]);
      // A payment that does not count yet says so.
      expect(all('[data-testid="sponsor-window-payments"] li', window_()).map(words)).toEqual([
        '26/10/2026كفالة أسر شهريةمعلق18,000.00 ج.م.',
        '26/09/2026كفالة أسر شهرية18,000.00 ج.م.',
      ]);
      expect(asked('/api/spn/sponsorships')).toEqual(['GET /api/spn/sponsorships?supplierId=noor&page=0&pageSize=500']);
      expect(asked('/api/spn/payments')).toEqual(['GET /api/spn/payments?supplierId=noor&page=0&pageSize=5']);
      expect(part('sponsor-window-all-payments')).toBeNull();
    });

    it('with more than five payments, a link leads to all of them on the page of the sponsor', async () => {
      answers['/api/spn/payments'] = () => ({ body: ['5', '4', '3', '2', '1'].map((n) => payment(n, `2026-0${n}-26`, 'Approved')), total: 6 });
      await open(OFFICER, '?open=noor');
      await until(() => expect(part('sponsor-window-all-payments')).not.toBeNull());
      expect(all('[data-testid="sponsor-window-payments"] li', window_())).toHaveLength(5);
      expect(decodeURIComponent(part('sponsor-window-all-payments')!.getAttribute('href')!)).toBe('/sponsors/noor/statement?returnUrl=/sponsors');
    });

    it('with no sponsorship and no payment, it says so', async () => {
      answers['/api/spn/sponsorships'] = answers['/api/spn/payments'] = () => ({ body: [], total: 0 });
      await open(OFFICER, '?open=emad');
      await until(() => expect(words(part('sponsor-window-payments'))).toContain('لم يدفع شيئًا بعد.'));
      expect(words(part('sponsor-window-sponsorships'))).toContain('لا كفالات لهذا الكفيل.');
    });

    it('who may not see money: who it is and how to reach them, and nothing else asked or offered', async () => {
      await open(STOREKEEPER, '?open=noor');
      await until(() => expect(title()).toBe('مؤسسة نور الخير'));
      await shown();
      expect(words(window_())).toContain('اتصال');
      expect(part('sponsor-due')).toBeNull();
      expect(words(window_())).not.toContain('ج.م.');
      expect(words(window_())).not.toContain('الكفالات');
      expect(words(window_())).not.toContain('الدفعات');
      expect(buttons()).toEqual([]);
      expect(calls.filter((c) => c.includes('/sponsorships') || c.includes('/payments'))).toEqual([]);
    });

    it('a sponsor that cannot be read says so, and one press asks again', async () => {
      let broken = true;
      answers['/api/spn/sponsors/far'] = () => (broken ? { status: 500 } : { body: sponsor('far', 'ليلى فاروق') });
      await open(OFFICER, '?open=far');
      await until(() => expect(words(window_())).toContain('تعذّر تحميل الكفيل.'));
      expect(buttons()).toEqual([]);
      broken = false;
      press('إعادة المحاولة', window_());
      await until(() => expect(title()).toBe('ليلى فاروق'));
    });

    it('sponsorships that cannot be read fail alone, and are asked for again alone', async () => {
      let broken = true;
      answers['/api/spn/sponsorships'] = () => (broken ? { status: 500 } : { body: SPONSORSHIPS, total: 2 });
      await open(OFFICER, '?open=noor');
      await until(() => expect(words(part('sponsor-window-sponsorships'))).toContain('تعذّر تحميل الكفالات.'));
      await until(() => expect(all('[data-testid="sponsor-window-payments"] li', window_())).toHaveLength(2));
      broken = false;
      press('إعادة المحاولة', part('sponsor-window-sponsorships')!);
      await until(() => expect(all('[data-testid="sponsor-window-sponsorships"] a', window_())).toHaveLength(2));
      expect(asked('/api/spn/payments')).toHaveLength(1);
    });

    it.each([
      ['an unknown id', (): Answer => ({ status: 404 })],
      ['a vendor', (): Answer => ({ body: sponsor('far', 'شركة توريد', { supplierType: 'Vendor' }) })],
    ])('%s is «غير موجود», with nothing to press but «إغلاق»', async (_, answer) => {
      answers['/api/spn/sponsors/far'] = answer;
      await open(OFFICER, '?open=far');
      await until(() => expect(words(window_())).toContain('غير موجود.'));
      expect(words(window_())).not.toContain('شركة توريد');
      expect(buttons()).toEqual([]);
      expect(window_().querySelector('[aria-label="فتح كصفحة"]')).toBeNull();
      expect(calls.filter((c) => c.includes('/sponsorships') || c.includes('/payments'))).toEqual([]);
    });

    it.each([
      ['Beneficiaries.SponsorPayments.Record', 'تسجيل دفعة', '/sponsorships?tab=payments&new=1&supplierId=noor'],
      ['Beneficiaries.Sponsorships.Manage', 'كفالة جديدة', '/sponsorships?tab=sponsorships&new=1&supplierId=noor'],
    ])('with only %s, «%s» is the one button, and opens its form for this sponsor', async (permission, label, to) => {
      await open(['Beneficiaries.Sponsorships.View', permission], '?open=noor');
      await until(() => expect(buttons()).toEqual([label]));
      press(label, window_());
      await until(() => expect(url()).toBe(to));
    });

    it('with both, the payment is the main one', async () => {
      await open(OFFICER, '?open=noor');
      await until(() => expect(buttons()).toEqual(['تسجيل دفعة', 'كفالة جديدة']));
    });

    it('no button without the permission of the page it opens', async () => {
      await open(OFFICER.filter((p) => p !== 'Beneficiaries.Sponsorships.View'), '?open=noor');
      await until(() => expect(title()).toBe('مؤسسة نور الخير'));
      expect(buttons()).toEqual([]);
    });

    it('a stopped sponsor offers neither, and one who is late is seen to be stopped too', async () => {
      await open(OFFICER, '?open=emad');
      await until(() => expect(all('[data-testid="drawer-chips"] ams-pill', window_()).map(words)).toEqual(['غير نشط']));
      expect(buttons()).toEqual([]);
      TestBed.resetTestingModule();
      answers['/api/spn/sponsors/hany'] = () => ({ body: sponsor('hany', 'هاني فؤاد', { isLate: true, isActive: false }) });
      await open(OFFICER, '?open=hany');
      await until(() => expect(all('[data-testid="drawer-chips"] ams-pill', window_()).map(words)).toEqual(['متأخر', 'غير نشط']));
      expect(buttons()).toEqual([]);
    });

    it('«فتح كصفحة» opens the page of the sponsor, which leads back to this list', async () => {
      await open(OFFICER, '?f.money=late&open=noor');
      await until(() => expect(title()).toBe('مؤسسة نور الخير'));
      window_().querySelector<HTMLElement>('[aria-label="فتح كصفحة"]')!.click();
      await until(() => expect(url()).toBe('/sponsors/noor?returnUrl=/sponsors?f.money=late'));
    });

    it('«كفيل جديد», from the button or from ?new=1, saves and opens the new sponsor', async () => {
      await open(OFFICER, '?new=1');
      await until(() => expect(title()).toBe('كفيل جديد'));
      // A reload does not ask again.
      await until(() => expect(url()).toBe('/sponsors'));
      await until(() => expect(all('[data-testid="sponsor-type"] option', window_()).length).toBeGreaterThan(1));
      const name = window_().querySelector<HTMLInputElement>('[data-testid="sponsor-name"] input')!;
      name.value = 'سعاد مصطفى';
      name.dispatchEvent(new Event('input'));
      const type = window_().querySelector<HTMLSelectElement>('[data-testid="sponsor-type"] select')!;
      type.value = [...type.options].find((o) => words(o) === 'متبرع فرد')!.value;
      type.dispatchEvent(new Event('change'));
      harness.detectChanges();
      window_().querySelector<HTMLElement>('[data-testid="dialog-save"] button')!.click();
      await until(() => expect(title()).toBe('سعاد مصطفى'));
      expect(calls).toContain('POST /api/suppliers');
      await until(() => expect(url()).toBe('/sponsors?open=made'));
    });
  });

  describe("the sponsor's own page", () => {
    const offered = (): string[] => ['sponsor-new-sponsorship', 'sponsor-pay'].filter((id) => root().querySelector(`[data-testid="${id}"] button`));
    const heading = (): string => words(root().querySelector('h1'));

    it.each([
      ['sponsor-pay', '/sponsorships?tab=payments&new=1&supplierId=noor'],
      ['sponsor-new-sponsorship', '/sponsorships?tab=sponsorships&new=1&supplierId=noor'],
    ])('%s opens the same form as the window does', async (id, to) => {
      await open(OFFICER, '/noor');
      await until(() => expect(offered()).toEqual(['sponsor-new-sponsorship', 'sponsor-pay']));
      root().querySelector<HTMLElement>(`[data-testid="${id}"] button`)!.click();
      await until(() => expect(url()).toBe(to));
    });

    it.each([
      ['a stopped sponsor', OFFICER, '/emad', 'عماد نصر'],
      ['a person who may not open the sponsorships', OFFICER.filter((p) => p !== 'Beneficiaries.Sponsorships.View'), '/noor', 'مؤسسة نور الخير'],
    ])('neither for %s', async (_, permissions, at, name) => {
      await open(permissions, at);
      await until(() => expect(heading()).toBe(name));
      expect(offered()).toEqual([]);
    });

    it('says «الكفيل»', async () => {
      await open(OFFICER, '/noor');
      await until(() => expect(all('[role="tablist"]').map((e) => e.getAttribute('aria-label'))).toEqual(['أقسام ملف الكفيل']));
      expect(root().querySelector('[data-testid="sponsor-kpis"] [role="list"]')!.getAttribute('aria-label')).toBe('مؤشرات الكفيل');
      TestBed.resetTestingModule();
      answers['/api/spn/sponsors/far'] = () => ({ status: 500 });
      await open(OFFICER, '/far');
      await until(() => expect(words(root())).toContain('تعذّر تحميل الكفيل.'));
    });
  });
});
