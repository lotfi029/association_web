import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LendingDetail } from '@data/inventory/models/lending.model';
import { formatDateOnly, plainText } from '@util/date';
import { day, detail, device, LENDINGS, loan, Manage, openScreen, Refusal, View, type Answer } from './lending.fixture';
import { LendingPage } from './lending-page';

const PAGE = 'inventory/lending/:id';
const LOAN = loan(1, { status: 'PartiallyReturned', statusAr: 'مُعاد جزئيًا', memberNameAr: 'منى أحمد' });
const dateText = (iso: string): string => plainText(formatDateOnly(iso));

const FULL: LendingDetail = detail(LOAN, {
  items: [
    device(1),
    device(2, { isOpen: false, returnedOn: day(-2), outcome: 'Returned', outcomeAr: 'أُعيد', conditionIn: 'Fair', conditionInAr: 'مقبول', returnId: 'r1', returnNumber: 'LRT_000001', unitStatusAr: 'متاح' }),
  ],
  periodChanges: [{ id: 'c1', changeType: 'Extend', changeTypeAr: 'تمديد', oldPeriodType: 'Fixed', oldDate: day(-30), newPeriodType: 'Fixed', newDate: day(-5), reason: 'طلبت الأسرة', byEmployeeId: 'e1', atUtc: '2026-05-01T08:00:00Z' }],
  returns: [{ id: 'r1', number: 'LRT_000001', returnedOn: day(-2), returnedByName: 'خالد', warehouseId: 'w1', lines: 1 }],
});

const answering = (d: LendingDetail): Answer => (req) => (req.url === `${LENDINGS}/${LOAN.id}` ? d : undefined);

/** One loan on its own page; only the wire is faked. */
describe('a loan', () => {
  it('is named by its family with the member under it, and shows its devices, returns and period changes', async () => {
    const { el, words } = await openScreen(LendingPage, { path: PAGE, answer: answering(FULL) });
    expect(words(el.querySelector('h1'))).toBe('أسرة 1');
    const part = (name: string): string => words(el.querySelector(`[data-testid="lnd-${name}"]`));
    for (const text of ['أسرة 1', 'منى أحمد', 'بعد كسر', 'مستلم 1', '01000000001', dateText(day(-60)), dateText(day(-5))]) expect(part('facts')).toContain(text);
    expect(el.textContent).toContain('متأخرة 5 أيام');
    for (const text of ['AST_000001', 'لدى الأسرة', 'AST_000002', 'مقبول', dateText(day(-2))]) expect(part('devices')).toContain(text);
    for (const text of ['LRT_000001', 'خالد']) expect(part('returns')).toContain(text);
    for (const text of ['تمديد', 'طلبت الأسرة', dateText(day(-30))]) expect(part('periods')).toContain(text);
  });

  it('has its history in a tab of its own, which the address keeps', async () => {
    const events = [
      { atUtc: '2026-05-01T08:00:00Z', kind: 'Created', kindAr: 'إنشاء المسودة', unitNumber: null, documentNumber: 'LND_000001', note: null, byEmployeeId: 'e1' },
      { atUtc: '2026-05-02T08:00:00Z', kind: 'HandedOver', kindAr: 'تسليم', unitNumber: 'AST_000001', documentNumber: 'LND_000001', note: 'سُلِّم سليمًا', byEmployeeId: 'e1' },
    ];
    const answer: Answer = (req) => (req.url.endsWith('/timeline') ? events : answering(FULL)(req));
    const { el, press, calls, words } = await openScreen(LendingPage, { path: PAGE, answer });
    expect(calls.some((c) => c.url.endsWith('/timeline'))).toBe(false);
    await press('السجل');
    expect(TestBed.inject(Router).url).toBe(`/inventory/lending/${LOAN.id}?at=log`);
    expect([...el.querySelectorAll('[data-testid="lnd-timeline"] li')].map(words)).toEqual([
      expect.stringContaining('إنشاء المسودة'), expect.stringMatching(/تسليم AST_000001.*سُلِّم سليمًا/),
    ]);
    expect(el.querySelector('[data-testid="lnd-devices"]')).toBeNull();
  });

  describe('its papers', () => {
    const saved: string[] = [];
    beforeEach(() => {
      saved.length = 0;
      URL.createObjectURL = () => 'blob:x';
      URL.revokeObjectURL = () => undefined;
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        saved.push(this.download);
      });
    });
    afterEach(() => vi.restoreAllMocks());
    const pdf: Answer = (req) => (req.responseType === 'blob' ? new Blob(['%PDF'], { type: 'application/pdf' }) : answering(FULL)(req));

    it('the pledge and the receipt of a return open as PDF', async () => {
      const { el, press, calls } = await openScreen(LendingPage, { path: PAGE, answer: pdf });
      await press('طباعة الإقرار');
      await press('طباعة الإيصال', el.querySelector('[data-testid="lnd-returns"]'));
      expect(calls.filter((c) => c.responseType === 'blob').map((c) => c.url)).toEqual([`${LENDINGS}/${LOAN.id}/pledge.pdf`, '/api/inventory/lending-returns/r1/receipt.pdf']);
      expect(saved).toEqual(['إقرار-LND_000001.pdf', 'مرتجع-LRT_000001.pdf']);
    });

    it('a paper that was refused says why, and nothing is saved', async () => {
      const why = new Blob([JSON.stringify({ type: 'about:blank', status: 404, title: 'Lending.NotFound', detail: 'الإعارة غير موجودة.' })], { type: 'application/problem+json' });
      const { el, press } = await openScreen(LendingPage, { path: PAGE, answer: (req) => (req.responseType === 'blob' ? new Refusal(404, why) : answering(FULL)(req)) });
      await press('طباعة الإقرار');
      expect(el.querySelector('[role="alert"]')?.textContent).toContain('الإعارة غير موجودة.');
      expect(saved).toEqual([]);
    });
  });

  it('says which need it was made for; a hidden one is never named', async () => {
    const need = { id: 'n1', number: 'NED-0007', hidden: false };
    const { el, words } = await openScreen(LendingPage, { path: PAGE, answer: answering({ ...FULL, needs: [need] }) });
    expect(words(el.querySelector('[data-testid="need-chip"]'))).toBe('احتياج NED-0007');
    TestBed.resetTestingModule();
    const hidden = await openScreen(LendingPage, { path: PAGE, answer: answering({ ...FULL, needs: [{ id: null, number: null, hidden: true }] }) });
    expect(hidden.words(hidden.el.querySelector('[data-testid="need-chip-hidden"]'))).toBe('احتياج محجوب');
  });

  it('its attached files open from it', async () => {
    const file = { id: 'a1', kind: 'Pledge', originalName: 'pledge.png', contentType: 'image/png', sizeBytes: 9, uploadedAtUtc: '2026-05-01T08:00:00Z' };
    const { press, calls } = await openScreen(LendingPage, { path: PAGE, answer: answering({ ...FULL, attachments: [file] }) });
    await press('فتح pledge.png');
    expect(calls.at(-1)!.url).toBe('/api/inventory/lending-attachments/a1');
  });

  const steps = async (status: 'Draft' | 'Active' | 'PartiallyReturned' | 'Returned' | 'Cancelled', held: readonly string[]): Promise<string[]> => {
    TestBed.resetTestingModule();
    const { el, words } = await openScreen(LendingPage, { path: PAGE, held, answer: answering(detail(loan(1, { status }))) });
    const all = ['تسليم', 'إرجاع', 'تمديد', 'طباعة الإقرار', 'إلغاء المسودة'];
    return [...el.querySelectorAll('button')].map(words).filter((name) => all.includes(name));
  };

  it('offers what its state allows, to who may do it', async () => {
    expect(await steps('Draft', [View, Manage])).toEqual(['تسليم', 'طباعة الإقرار', 'إلغاء المسودة']);
    expect(await steps('Active', [View, Manage])).toEqual(['إرجاع', 'تمديد', 'طباعة الإقرار']);
    expect(await steps('PartiallyReturned', [View, Manage])).toEqual(['إرجاع', 'تمديد', 'طباعة الإقرار']);
    expect(await steps('Returned', [View, Manage])).toEqual(['طباعة الإقرار']);
    expect(await steps('Cancelled', [View, Manage])).toEqual([]);
    expect(await steps('Active', [View])).toEqual(['طباعة الإقرار']);
  });

  describe('a draft', () => {
    const DRAFT = loan(1, { status: 'Draft', isOverdue: false });
    const withPledge = async (handOver: unknown) => {
      const screen = await openScreen(LendingPage, { path: PAGE, answer: (req) => (req.method === 'POST' ? { id: 'a1' } : req.method === 'PUT' ? handOver : answering(detail(DRAFT))(req)) });
      await screen.press('تسليم');
      await screen.attach('pledge.pdf');
      await screen.press('تسليم', screen.dialog());
      return screen;
    };

    it('is handed over with the signed pledge first, and is read again', async () => {
      const { calls, dialog } = await withPledge(null);
      const writes = calls.filter((c) => c.method !== 'GET');
      expect(writes.map((c) => `${c.method} ${c.url}`)).toEqual([`POST ${LENDINGS}/${LOAN.id}/attachments`, `PUT ${LENDINGS}/${LOAN.id}/handover`]);
      expect(calls.at(-1)!.url).toBe(`${LENDINGS}/${LOAN.id}`);
      expect(dialog()).toBeNull();
    });

    it('a refused hand-over keeps the form, with the words of the server', async () => {
      const { dialog } = await withPledge(new Refusal(409, 'الجهاز لم يعد متاحًا.'));
      expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('الجهاز لم يعد متاحًا.');
    });
  });

  it('a loan that is not there says so; one that could not be read offers another try', async () => {
    const gone = await openScreen(LendingPage, { path: PAGE, answer: () => new Refusal(404, 'x') });
    expect(gone.el.textContent).toContain('هذه الإعارة غير موجودة أو خارج مخازنك.');
    TestBed.resetTestingModule();
    const failed = await openScreen(LendingPage, { path: PAGE, answer: () => new Refusal(500, 'x') });
    expect(failed.el.textContent).toContain('إعادة المحاولة');
  });

  it('opens on its history from an address that names it', async () => {
    const { el } = await openScreen(LendingPage, { path: PAGE, query: '?at=log', answer: (req) => (req.url.endsWith('/timeline') ? [] : answering(FULL)(req)) });
    expect(el.querySelector('[data-testid="lnd-timeline"]')).not.toBeNull();
  });

  it('goes to a file from its window, whatever its state', async () => {
    const answer: Answer = (req) => (req.url === `${LENDINGS}/export` ? new Blob(['x']) : answering(FULL)(req));
    const { sent, press } = await openScreen(LendingPage, { path: PAGE, held: [View], answer });
    await press('تصدير');
    await press('بي دي إف');
    expect(sent('POST').map((r) => [r.url, r.body])).toEqual([[`${LENDINGS}/export`, { ids: [LOAN.id], format: 'pdf' }]]);
  });
});
