import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { InventoryPermissions } from '@core/permissions/permissions';
import { day, detail, device, LENDINGS, loan, Manage, openScreen, Refusal, View, type Answer } from './lending.fixture';
import { LendingNowTab } from './now-tab';

const LATE = loan(1, { memberNameAr: 'منى أحمد', devices: [{ nameAr: 'كرسي متحرك', count: 2 }] });
const SOON = loan(2, { expectedReturnDate: day(3), isOverdue: false, isDueSoon: true });
const LONG = loan(3, { periodType: 'Open', lentOn: day(-200), expectedReturnDate: null, isOverdue: false, isOpenFollowUp: true });
const FIGURES = {
  available: 9, onLoan: 14, openEnded: 6, overdue: 5, dueSoon: 2, underMaintenance: 1, pendingRetirementRequests: 4, overdueList: [], dueSoonList: [], openFollowUpList: [],
  overdueLoans: 3, dueSoonLoans: 2, openFollowUpLoans: 7,
};

const answer: Answer = (req) => {
  if (req.url === `${LENDINGS}/dashboard`) return FIGURES;
  if (req.url === LENDINGS && req.params.get('due') === 'now') return [LATE, SOON, LONG];
  return undefined;
};

/** «متأخرة 3», of every figure. */
const figures = (el: HTMLElement): string[] => [...el.querySelectorAll('[data-figure]')].map((f) => ['dt', 'dd'].map((q) => f.querySelector(q)!.textContent!.trim()).join(' '));

/** «المطلوب الآن» of lending; only the wire is faked. */
describe('LendingNowTab', () => {
  it('is one list in the order of the server: the family with its member, the devices, the date and the receiver with the phone', async () => {
    const { rows } = await openScreen(LendingNowTab, { answer });
    expect(rows()).toHaveLength(3);
    for (const text of ['أسرة 1', 'منى أحمد', 'LND_000001', 'كرسي متحرك', 'جهازان', 'متأخرة 5 أيام', 'مستلم 1', '01000000001']) expect(rows()[0]).toContain(text);
    for (const text of ['أسرة 2', 'باقٍ 3 أيام']) expect(rows()[1]).toContain(text);
    for (const text of ['أسرة 3', 'مفتوحة منذ 200 يوم']) expect(rows()[2]).toContain(text);
  });

  it('has the seven figures in one row above the list, the first three counting its loans', async () => {
    const { el } = await openScreen(LendingNowTab, { answer });
    const row = el.querySelector('[data-testid="lnd-figures"]')!;
    expect(figures(el)).toEqual([
      'متأخرة 3', 'قرب الموعد 2', 'مفتوحة منذ مدة طويلة 7', 'لدى الأسر 14', 'متاحة 9', 'في الصيانة 1', 'طلبات تكهين 4',
    ]);
    expect(row.compareDocumentPosition(el.querySelector('table')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('figures that could not be read are «—», never 0, and the list stays', async () => {
    const { el, rows } = await openScreen(LendingNowTab, { answer: (req) => (req.url.endsWith('/dashboard') ? new Refusal(500, 'x') : answer(req)) });
    expect(figures(el).map((text) => text.split(' ').at(-1))).toEqual(['—', '—', '—', '—', '—', '—', '—']);
    expect(rows()).toHaveLength(3);
  });

  it('a row is taken back or extended with its own buttons, an open one is given a date', async () => {
    const { el, words } = await openScreen(LendingNowTab, { answer });
    const buttons = [...el.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('button')].map(words));
    expect(buttons).toEqual([['إرجاع', 'تمديد'], ['إرجاع', 'تمديد'], ['إرجاع', 'تحديد موعد']]);
  });

  it('«إرجاع» on a row opens the form with the devices still out, and the list reads itself again', async () => {
    let returned = false;
    const { el, dialog, press, sent, calls } = await openScreen(LendingNowTab, {
      answer: (req) => {
        if (req.method === 'POST') returned = true;
        if (req.method === 'POST') return { id: 'r1', number: 'LRT_000001', lendingStatus: 'PartiallyReturned', retirementRequestId: null, retirementNumber: null };
        if (req.url === `${LENDINGS}/${LATE.id}`) return detail(LATE, { items: [device(1), device(2, { isOpen: false })] });
        return answer(req);
      },
    });
    await press('إرجاع', el.querySelector('tbody tr'));
    expect(dialog()!.textContent).toContain('AST_000001');
    expect(dialog()!.textContent).not.toContain('AST_000002');
    const before = calls.filter((c) => c.params.get('due') === 'now').length;
    await press('إرجاع', dialog());
    expect(returned).toBe(true);
    expect(sent('POST')[0].url).toBe(`${LENDINGS}/${LATE.id}/returns`);
    expect(sent('POST')[0].body).toMatchObject({ returnedByName: 'مستلم 1', warehouseId: 'w1', lines: [{ lendingItemId: 'line1', conditionIn: 'Good', outcome: 'ToStock', note: null }] });
    expect(dialog()).toBeNull();
    expect(calls.filter((c) => c.params.get('due') === 'now').length).toBe(before + 1);
  });

  it('a row opens the loan in the side window, which has its own page', async () => {
    const { el, dialog, press, settle, words } = await openScreen(LendingNowTab, { answer: (req) => (req.url === `${LENDINGS}/${LATE.id}` ? detail(LATE) : answer(req)) });
    el.querySelector<HTMLElement>('tbody tr')!.click();
    await settle();
    expect(TestBed.inject(Router).url).toBe(`/inventory/lending?open=${LATE.id}`);
    expect(words(dialog()!.querySelector('h2'))).toBe('أسرة 1');
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await press('فتح كصفحة', dialog());
    expect(go.mock.calls.map(([to]) => to)).toContain(`/inventory/lending/${LATE.id}`);
  });

  describe('an address that names a step', () => {
    const at = (l: typeof LATE, step: string, held?: readonly string[]) =>
      openScreen(LendingNowTab, { query: `?open=${l.id}&do=${step}`, held, answer: (req) => (req.url === `${LENDINGS}/${l.id}` ? detail(l) : answer(req)) });
    const title = ({ dialog, words }: Awaited<ReturnType<typeof at>>) => words(dialog()?.querySelector('h2'));

    it('opens the loan at «إرجاع», once: closing the form leaves the loan, and the address no longer asks for it', async () => {
      const screen = await at(LATE, 'return');
      expect(title(screen)).toBe('إرجاع الأجهزة');
      expect(screen.dialog()!.textContent).toContain('AST_000001');
      expect(TestBed.inject(Router).url).toBe(`/inventory/lending?open=${LATE.id}`);
      expect(screen.sent('POST')).toEqual([]);
      await screen.press('إلغاء', screen.dialog());
      expect(title(screen)).toBe('أسرة 1');
    });

    it('at «تمديد», and at «تحديد موعد» for an open loan', async () => {
      const extend = await at(LATE, 'period');
      expect(extend.words(extend.dialog())).toContain('تعديل المدة');
      expect(extend.words(extend.dialog())).toContain('الموعد الجديد');
      TestBed.resetTestingModule();
      const date = await at(LONG, 'period');
      expect([...date.dialog()!.querySelectorAll('button')].map(date.words)).toContain('تحديد الموعد');
    });

    it('a loan that was finished meanwhile, or a person who may not do it, has the loan alone', async () => {
      expect(title(await at(loan(1, { status: 'Returned', isOverdue: false }), 'return'))).toBe('أسرة 1');
      TestBed.resetTestingModule();
      expect(title(await at(LATE, 'return', [View]))).toBe('أسرة 1');
    });
  });

  it('who may only read has the rows and the phones, and no button that would be refused', async () => {
    const { el, rows } = await openScreen(LendingNowTab, { held: [View], answer });
    expect(rows()).toHaveLength(3);
    expect(el.querySelectorAll('tbody button')).toHaveLength(0);
    expect(el.querySelector('tbody a[href^="tel:"]')).not.toBeNull();
  });

  it('a receiver with no phone is called on the phone of the family, which says so', async () => {
    const { rows, el } = await openScreen(LendingNowTab, { answer: (req) => (req.params.get('due') === 'now' ? [loan(1, { receiverPhone: null, familyPhone: '01222222222' }), loan(2, { receiverPhone: null })] : answer(req)) });
    expect(rows()[0]).toContain('هاتف الأسرة 01222222222');
    expect(el.querySelector('tbody a[href^="tel:"]')!.getAttribute('href')).toBe('tel:01222222222');
    expect(rows()[1]).toContain('لا يوجد رقم');
  });

  it('a mobile number opens WhatsApp too', async () => {
    const { el } = await openScreen(LendingNowTab, { answer });
    expect(el.querySelector('tbody a[href^="https://wa.me/"]')!.getAttribute('href')).toBe('https://wa.me/201000000001');
  });

  it('nothing late or near is good news; a failed read is never an empty list', async () => {
    const none = await openScreen(LendingNowTab, { answer: (req) => (req.params.get('due') === 'now' ? [] : answer(req)) });
    expect(none.el.textContent).toContain('لا إعارة متأخرة ولا قريبة الموعد ولا مفتوحة منذ مدة طويلة.');
    TestBed.resetTestingModule();
    const failed = await openScreen(LendingNowTab, { answer: (req) => (req.params.get('due') === 'now' ? new Refusal(500, 'x') : answer(req)) });
    expect(failed.el.textContent).toContain('إعادة المحاولة');
    expect(failed.el.textContent).not.toContain('لا إعارة متأخرة');
  });

  it('«مطابقة الأرصدة» names the items whose balance is not their devices, for who may see the stock', async () => {
    const gap = { itemId: 'i1', itemCode: 'ITM-1', warehouseId: 'w1', balance: 5, units: 4 };
    const seeing = await openScreen(LendingNowTab, {
      held: [View, InventoryPermissions.Stock.View, InventoryPermissions.Warehouses.View],
      answer: (req) => (req.url === '/api/inventory/lending/reconcile' ? [gap] : req.url === '/api/inventory/warehouses' ? [{ id: 'w1', nameAr: 'الرئيسي', isActive: true }] : answer(req)),
    });
    expect(seeing.calls.some((c) => c.url.endsWith('/reconcile'))).toBe(false);
    await seeing.press('مطابقة الأرصدة');
    for (const text of ['ITM-1', 'الرئيسي', '5', '4']) expect(seeing.dialog()!.textContent).toContain(text);
    TestBed.resetTestingModule();
    const { el } = await openScreen(LendingNowTab, { held: [View, Manage], answer });
    expect(el.textContent).not.toContain('مطابقة الأرصدة');
  });
});
