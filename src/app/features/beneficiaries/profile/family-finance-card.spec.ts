import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { monthStartCairo, todayCairo } from '@core/date/date';
import { PermissionService } from '@core/permissions/permission.service';
import type { FamilyPaymentItem, FamilyPayments } from '@data/finance/models/family-payment.model';
import { FamilyFinanceCard } from './family-finance-card';

const MONEY = 'Finance.Transactions.View';
const SPONSORSHIPS = 'Beneficiaries.Sponsorships.View';

const item = (over: Partial<FamilyPaymentItem>): FamilyPaymentItem => ({
  transactionId: 'doc', number: 'EXP_1', date: '2026-12-01', source: 'Direct', fundId: 'f', fundNameAr: 'الصندوق العام', amount: 100, status: 'Approved',
  isReversed: false, counted: true, ...over,
});
const answer = (items: FamilyPaymentItem[], over: Partial<FamilyPayments> = {}): FamilyPayments => ({
  familyId: 'fam', from: null, to: null, received: 100, loans: 0, lastMovementOn: '2026-12-01', items, ...over,
});

describe('FamilyFinanceCard', () => {
  let held: string[];
  let http: HttpTestingController;
  let fixture: ComponentFixture<FamilyFinanceCard>;
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const texts = (selector: string): string[] => [...el().querySelectorAll(selector)].map((e) => e.textContent!.trim());
  const text = (id: string): string[] => texts(`[data-testid="${id}"]`);
  const settle = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
  };

  beforeEach(() => {
    held = [MONEY, SPONSORSHIPS];
    const has = (p: string): boolean => held.includes(p);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has, hasAny: (all: string[]) => all.some(has) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  function show(): void {
    fixture = TestBed.createComponent(FamilyFinanceCard);
    fixture.componentRef.setInput('familyId', 'fam');
    fixture.detectChanges();
  }
  const asked = (): TestRequest => http.expectOne((r) => r.url === '/api/finance/families/fam/payments');
  async function reply(body: FamilyPayments, total = body.items.length): Promise<void> {
    asked().flush(body, { headers: { 'X-Total-Count': String(total) } });
    await settle();
  }
  async function pick(period: string): Promise<void> {
    el().querySelector<HTMLButtonElement>(`[data-segment="${period}"]`)!.click();
    await settle();
  }

  it('asks for this year first, then for the period picked, and with no dates at all for «كل المدة»', async () => {
    show();
    const query = (r: TestRequest): (string | null)[] => ['from', 'to', 'page', 'pageSize'].map((k) => r.request.params.get(k));
    const year = asked();
    expect(query(year)).toEqual([`${todayCairo().slice(0, 4)}-01-01`, todayCairo(), '0', '5']);
    year.flush(answer([item({})]));
    await settle();
    await pick('month');
    const month = asked();
    expect(query(month)).toEqual([monthStartCairo(), todayCairo(), '0', '5']);
    month.flush(answer([]));
    await settle();
    await pick('all');
    const all = asked();
    expect(query(all)).toEqual([null, null, '0', '5']);
    all.flush(answer([]));
  });

  it('shows the totals apart, and each document with its source, own amount and status', async () => {
    show();
    const items = [
      item({ transactionId: '1' }),
      item({ transactionId: '2', source: 'Need', amount: 80 }),
      item({ transactionId: '3', source: 'Sponsorship', amount: 130, status: 'Draft', counted: false }),
      item({ transactionId: '4', source: 'Loan', amount: 1000 }),
    ];
    await reply(answer(items, { received: 180, loans: 1000 }));
    expect(text('family-finance-received')).toEqual(['180.00 ج.م.']);
    expect(text('family-finance-loans')).toEqual(['1,000.00 ج.م.']);
    expect(text('family-finance-last')).toEqual(['01/12/2026']);
    expect(text('family-payment-source')).toEqual(['صرف مباشر', 'احتياج', 'كفالة', 'قرض حسن']);
    expect(text('family-payment-amount')).toEqual(['100.00 ج.م.', '80.00 ج.م.', '130.00 ج.م.', '1,000.00 ج.م.']);
    expect(text('family-payment-status')[2]).toBe('مسودة');
    expect(text('family-payment-out')).toEqual(['لا يُحسب في المجموع']);
    expect(el().querySelector('[data-testid="family-payment-number"]')!.getAttribute('href')).toBe('/finance/transactions?open=1');
  });

  it('marks a reversed document «معكوس», strikes its amount and says it is not counted; a real 0 is 0', async () => {
    show();
    await reply(answer([item({ isReversed: true, counted: false })], { received: 0 }));
    expect(text('family-payment-status')).toEqual(['معكوس']);
    expect(el().querySelector('[data-testid="family-payment-amount"]')!.classList.contains('is-reversed')).toBe(true);
    expect(text('family-payment-out')).toEqual(['معكوس، لا يُحسب في المجموع']);
    expect(text('family-finance-received')).toEqual(['0.00 ج.م.']);
  });

  it('shows «—» for every amount and no link without Finance.Transactions.View', async () => {
    held = [SPONSORSHIPS];
    show();
    const items = [item({ amount: null }), item({ transactionId: '2', amount: null, isReversed: true, counted: false })];
    await reply(answer(items, { received: null, loans: null }));
    expect(texts('[data-money]')).toEqual(['—', '—', '—', '—']);
    expect(text('family-payment-status')).toEqual(['مُرحّل', 'معكوس']);
    expect(el().querySelectorAll('a').length).toBe(0);
  });

  it('shows nothing and asks for nothing without either permission', () => {
    held = [];
    show();
    http.expectNone(() => true);
    expect(el().textContent!.trim()).toBe('');
  });

  it('pages on the server, keeps the rows while the next page loads, and goes back to page 1 with another period', async () => {
    show();
    await reply(answer([item({})]), 7);
    el().querySelector<HTMLButtonElement>('button[aria-label="الصفحة التالية"]')!.click();
    await settle();
    expect(text('family-payment').length).toBe(1);
    const second = asked();
    expect(second.request.params.get('page')).toBe('1');
    second.flush(answer([item({ transactionId: '6', number: 'EXP_6' })]), { headers: { 'X-Total-Count': '7' } });
    await settle();
    expect(text('family-payment-number')).toEqual(['EXP_6']);
    await pick('all');
    expect(text('family-payment').length).toBe(0);
    const all = asked();
    expect(all.request.params.get('page')).toBe('0');
    all.flush(answer([]));
  });

  it('an empty period and a family with nothing at all say so', async () => {
    show();
    await reply(answer([]));
    expect(texts('ams-empty')).toEqual(['لا توجد حركة مالية في هذه الفترة.']);
    await pick('all');
    await reply(answer([], { lastMovementOn: null }));
    expect(texts('ams-empty')).toEqual(['لا توجد حركة مالية بعد.']);
  });

  it('a failed read (an API without the route answers 404) is a line with a retry', async () => {
    show();
    asked().flush(null, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(el().querySelector('ams-load-error')!.textContent).toContain('تعذّر تحميل ما استلمته الأسرة.');
    el().querySelector<HTMLButtonElement>('[data-testid="load-retry"] button')!.click();
    await settle();
    expect(el().querySelector('ams-load-error')).toBeNull();
    await reply(answer([item({})]));
    expect(text('family-payment').length).toBe(1);
  });
});
