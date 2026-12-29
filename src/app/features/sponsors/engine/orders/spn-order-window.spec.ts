import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { SpnOrderWindow } from './spn-order-window';

const ORDER = '/api/spn/orders/o1';
const CHECK = `${ORDER}/fund-check`;
const detail = (over: Record<string, unknown> = {}) => ({
  order: {
    id: 'o1', number: 'SPO_000001', sponsorshipId: 's1', sponsorshipNumber: 'SPN_000001', sponsorshipNameAr: 'كفالة', fundId: 'f1', fundNameAr: 'الكفالات', kind: 'Cash',
    status: 'Prepared', total: 800, lineCount: 0, confirmedCount: 0, createdAtUtc: '2026-12-24T08:00:00Z', approvedAtUtc: null, executedAtUtc: null, cancelReason: null, financeState: null, ...over,
  },
  fundBalanceAtExecution: null, notes: null, lines: [],
});
const LINE = {
  id: 'l1', needNumber: 'SNE_000001', needTitleAr: 'مصروف', recipient: { kind: 'Family', familyId: 'fa1', familyNumber: 'FAM_1', familyNameAr: 'أسرة' }, beneficiaryNameAr: null,
  dueDate: '2026-12-24', quantity: null, amount: 800, fundedBy: 'Pool', memberNameAr: null, issueNumber: null, issueStatus: null, delivery: 'Pending', deliveryNote: null, proofFileName: null,
};
const short = { fundId: 'f1', fundNameAr: 'الكفالات', isActive: true, amount: 800, balance: 1200, waiting: 500, missing: 100, enough: false };

/** association_docs#138: the order's window says whether the fund covers it; the balance itself only when the API sends it. */
describe('SpnOrderWindow and its fund', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function opened(over: Record<string, unknown> = {}, lines: readonly unknown[] = []) {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => true } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
    const fixture = TestBed.createComponent(SpnOrderWindow);
    fixture.componentRef.setInput('orderId', 'o1');
    fixture.componentRef.setInput('open', true);
    const http = TestBed.inject(HttpTestingController);
    const settle = async (): Promise<void> => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    await settle();
    http.expectOne(ORDER).flush({ ...detail(over), lines });
    await settle();
    return { http, settle };
  }
  const notes = (): string[] => [...document.querySelectorAll('[data-testid="fund-note"]')].map((n) => n.textContent!.replace(/[\u2066-\u2069]/g, '').trim());
  const execute = () => document.querySelector<HTMLButtonElement>('[data-testid="spn-order-execute"] button')!;

  it('short, for a caller who may see money', async () => {
    const { http, settle } = await opened();
    http.expectOne(CHECK).flush(short);
    await settle();
    expect(notes()).toEqual(['في صندوق الكفالات 1,200.00 ج.م، ينتظر الترحيل منها 500.00 ج.م. ينقصه 100.00 ج.م.']);
    expect(execute().disabled).toBe(false);
  });

  it('for anyone else only that it is short, and the balance is not read from the engine', async () => {
    const { http, settle } = await opened();
    http.expectOne(CHECK).flush({ ...short, balance: null, waiting: null, missing: null });
    await settle();
    expect(notes()).toEqual(['رصيد صندوق الكفالات لا يكفي الآن.']);
    http.expectNone((r) => r.url.includes('/funds/'));
  });

  it.each([
    ['Prepared', null, true], ['Executed', 'Waiting', false], ['Executed', 'Posted', false], ['Executed', 'Cancelled', true], ['Executed', 'Rejected', true],
    ['Completed', 'Reversed', true], ['Completed', 'Posted', false], ['Cancelled', null, false],
  ])('%s with its document %s: can be cancelled = %s', async (status, financeState, can) => {
    await opened({ status, financeState });
    expect(document.querySelector('[data-testid="spn-order-cancel"]') !== null).toBe(can);
  });

  it.each([['Waiting', false], ['Posted', true]])('a delivery is confirmed only once the money is out: %s', async (financeState, can) => {
    await opened({ status: 'Executed', financeState }, [LINE]);
    expect([...document.querySelectorAll('[data-testid="spn-order-lines"] .cell-actions button')].length > 0).toBe(can);
  });

  it('a failed read leaves the window as it was', async () => {
    const { http, settle } = await opened();
    http.expectOne(CHECK).flush(null, { status: 500, statusText: 'Failed' });
    await settle();
    expect(notes()).toEqual([]);
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(execute().disabled).toBe(false);
  });

  it.each([{ status: 'Executed' }, { status: 'Cancelled' }, { kind: 'Goods' }])('asks nothing for %j', async (over) => {
    const { http } = await opened(over);
    http.expectNone(CHECK);
  });
});
