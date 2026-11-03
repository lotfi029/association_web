import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import type { SponsorMonthDashboard, SponsorMonthRow } from '@data/finance/models/sponsor-month.model';
import { SponsorshipDashboardPage } from './sponsorship-dashboard';

const MONTH_URL = '/api/finance/sponsorships/month';
const SPONSORS_URL = '/api/finance/sponsorships/month/sponsors';
const WAITING_URL = '/api/finance/sponsorship-needs/waiting';
const FUNDS = ['f1', 'f2'].map((id) => ({ id, code: id.toUpperCase(), nameAr: `صندوق ${id}`, kind: 'General', isActive: true }));

const DASH: SponsorMonthDashboard = {
  month: '2026-11-01',
  monthAr: 'نوفمبر 2026',
  kind: 'Current',
  reasonAr: 'الشهر الحالي، ويُعرض التالي بعد يوم 20 إذا اكتمل الدفع',
  defaultMonth: '2026-11-01',
  defaultMonthAr: 'نوفمبر 2026',
  defaultReasonAr: '',
  switchDay: 20,
  required: 1500,
  paid: 1000,
  balances: 200,
  available: 1200,
  remaining: 500,
  pendingPayments: 0,
  percent: 67,
  sponsors: 1,
  householdsWithSponsors: 2,
  householdsWithoutSponsor: 1,
  waitingLines: 3,
  legacyActive: 2,
};

const ROW: SponsorMonthRow = {
  supplierId: 's1',
  nameAr: 'كافل أ',
  supplierType: 'DonorIndividual',
  phone: null,
  isActive: true,
  month: '2026-12-01',
  monthAr: 'ديسمبر 2026',
  monthKind: 'Next',
  reasonAr: '',
  paidMonthAr: 'نوفمبر 2026',
  required: 1500,
  households: 2,
  paid: 1000,
  pendingCredits: 0,
  remaining: 500,
  available: 500,
  balance: 200,
  pendingPayments: 300,
  lastPaymentDate: '2026-11-02',
  status: 'Partial',
  statusAr: 'جزئي',
  percent: 67,
  graceDays: 10,
  sponsorships: 2,
  legacySponsorships: 0,
};

const settle = async (fixture: ComponentFixture<unknown>) => {
  for (let i = 0; i < 3; i++) {
    TestBed.tick();
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
  }
};

/** SPM (UI spec §2-§3): the month and the sponsors follow the header fund; the cards show the API's figures; the
 * «بطاقات | جدول» choice is remembered per employee (`ams.spm.view.<employeeId>`), never without an id. */
describe('SponsorshipDashboardPage (SPM)', () => {
  const header = signal<string | null>('f1');
  const employeeId = signal<string | null>('e1');
  let http: HttpTestingController;
  let fixture: ComponentFixture<SponsorshipDashboardPage>;

  const flushAll = () => {
    for (const r of http.match((x) => x.url === MONTH_URL)) r.flush(DASH);
    for (const r of http.match((x) => x.url === SPONSORS_URL)) r.flush([ROW], { headers: { 'X-Total-Count': '1' } });
    for (const r of http.match((x) => x.url === WAITING_URL)) r.flush([], { headers: { 'X-Total-Count': '0' } });
  };

  beforeEach(async () => {
    // ams-table switches to cards on a narrow viewport; jsdom has no matchMedia.
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    header.set('f1');
    employeeId.set('e1');
    try {
      localStorage.removeItem('ams.spm.view.e1');
    } catch {
      // storage unavailable
    }
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: PermissionService, useValue: { has: () => true, employeeId } },
        { provide: FundScopeStore, useValue: { ensureLoaded: () => undefined, ready: signal(true), fundIdParam: header, funds: signal(FUNDS), selectedFundId: header, canRead: signal(true) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SponsorshipDashboardPage);
    document.body.append(fixture.nativeElement);
    await settle(fixture);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('sends the header fund on both reads and follows a header switch', async () => {
    const month = http.match((r) => r.url === MONTH_URL);
    const sponsors = http.match((r) => r.url === SPONSORS_URL);
    expect(month.map((r) => r.request.params.get('fundId'))).toEqual(['f1']);
    expect(sponsors.map((r) => r.request.params.get('fundId'))).toEqual(['f1']);
    expect(sponsors[0].request.params.get('pageSize')).toBe('20');
    expect(sponsors[0].request.params.get('sort')).toBe('remaining');
    expect(sponsors[0].request.params.has('month')).toBe(false);
    header.set('f2');
    await settle(fixture);
    expect(http.match((r) => r.url === MONTH_URL).map((r) => r.request.params.get('fundId'))).toEqual(['f2']);
  });

  it('renders the KPIs, the legacy notice and a sponsor card on the next month', async () => {
    flushAll();
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-kpi="required"]')?.textContent).toContain('1,500.00');
    expect(el.querySelector('[data-kpi="without"]')?.textContent).toContain('3 بند بانتظار كافل');
    expect(el.querySelector('[data-testid="spm-legacy"]')?.textContent).toContain('كفالات بنظام قديم غير محسوبة في الشهر');
    const card = el.querySelector('[data-testid="spm-card"]') as HTMLElement;
    expect(card.textContent).toContain('ديسمبر 2026');
    expect(card.textContent).toContain('دفع نوفمبر 2026 كاملًا');
    expect(card.textContent).toContain('جزئي');
    expect(card.querySelector('[data-testid="spm-pending"]')?.textContent).toContain('قيد الاعتماد');
  });

  it('remembers the view per employee', async () => {
    flushAll();
    await settle(fixture);
    const table = (fixture.nativeElement as HTMLElement).querySelector('[data-segment="table"]') as HTMLButtonElement;
    table.click();
    await settle(fixture);
    expect(localStorage.getItem('ams.spm.view.e1')).toBe('"table"');
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid="spm-table"]')).not.toBeNull();
  });

  it('a manual month sends `month` and offers the way back', async () => {
    flushAll();
    await settle(fixture);
    ((fixture.nativeElement as HTMLElement).querySelector('[data-testid="spm-next"]') as HTMLButtonElement).click();
    await settle(fixture);
    const reqs = http.match((r) => r.url === MONTH_URL);
    expect(reqs.map((r) => r.request.params.get('month'))).toEqual(['2026-12-01']);
    reqs[0].flush({ ...DASH, month: '2026-12-01', monthAr: 'ديسمبر 2026', kind: 'Manual' });
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid="spm-back-default"]')?.textContent).toContain('العودة إلى نوفمبر 2026');
  });
});
