import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import type { NeedDto } from '@data/beneficiaries/models/need.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { NeedPressRunner } from './need-press';
import { NeedPressWindow } from './need-press-window';
import { NeedUndo } from './need-undo';

const SPEND = '/api/finance/expenses/from-needs';
const ISSUE = '/api/inventory/stock-issues/from-needs';
const UNDO = '/api/finance/expenses/undo-need';
const short = (missing: number) => ({
  fundName: 'مساعدات الأسر', has: 1000 - missing, needed: 1000, missing, after: -missing, canTakeRest: true, canGoBelowZero: false, reason: null,
  generalName: 'صندوق الخير العام', generalHas: 5000, generalAfter: 5000 - missing, generalBelowZero: false,
});
const refused = { status: 409, statusText: 'Conflict' };
const asError = (missing: number) => ({ status: 409, title: 'Finance.FundShort', detail: '', ...short(missing) });
const need = (id: string, kind: string) =>
  ({ id, number: id, familyId: 'f', familyNameAr: 'أسرة', kind, periodType: null, amount: 500, quantity: 1, itemNameAr: 'بطانية', unitNameAr: 'قطعة', status: 'Draft', missing: [], tags: [], turn: 'Other' }) as unknown as NeedDto;
const spend = (...needIds: string[]) => ({ docType: 'Expense', finishes: true, accountId: 'a', accountNameAr: 'البنك', categoryNameAr: 'مساعدات', amount: 500, before: 900, after: 400, needIds });
const issue = { docType: 'StockIssue', finishes: true, warehouseId: 'w', lines: [{ needId: 'n3', qty: 1, before: 5, after: 4 }] };

/** association_docs#157: many needs, one question about their fund, asked before anything is made. */
describe('money needs from a short fund', () => {
  let http: HttpTestingController;
  let root: HTMLElement;
  let settle: () => Promise<void>;
  const by = (id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const press = async (id: string): Promise<void> => {
    by(id)!.querySelector('button')!.click();
    await settle();
  };
  const mount = (fixture: ComponentFixture<unknown>): void => {
    root = fixture.nativeElement as HTMLElement;
    settle = async () => {
      for (let i = 0; i < 4; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r));
      }
      fixture.detectChanges();
    };
  };

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true } },
        { provide: ReferenceStore, useValue: { items: signal(new Map()), warehouses: signal(new Map()) } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  it('on the need\'s own page «ليس الآن» keeps the plan, to press again', async () => {
    const fixture = TestBed.createComponent(NeedPressWindow);
    fixture.componentRef.setInput('need', need('n1', 'Finance'));
    mount(fixture);
    await settle();
    http.expectOne((r) => r.url === '/api/finance/lookups/accounts').flush([]);
    http.expectOne(`${SPEND}/preview`).flush({ planned: [spend('n1')], refused: [], fundShort: short(300) });
    await settle();
    expect(fixture.componentInstance.ready()).toBe(false);
    await press('fund-offer-decline');
    expect([by('fund-offer'), fixture.componentInstance.ready()]).toEqual([null, true]);
  });

  async function pressed(needs: readonly NeedDto[], missing: number | null) {
    mount(TestBed.createComponent(NeedPressWindow));
    await settle();
    const answer = TestBed.inject(NeedPressRunner).run('execute', needs);
    await settle();
    http.expectOne((r) => r.url === '/api/finance/lookups/accounts').flush([]);
    const money = needs.filter((n) => n.kind === 'Finance').map((n) => n.id);
    http.expectOne(`${SPEND}/preview`).flush({ planned: money.map((id) => spend(id)), refused: [], fundShort: missing === null ? null : short(missing) });
    for (const r of http.match(`${ISSUE}/preview`)) r.flush({ planned: [issue], refused: [], warehouses: [{ id: 'w', nameAr: 'المخزن' }] });
    await settle();
    return { answer };
  }

  it('asks once for the total before the press, and sends the answer with the needs', async () => {
    const { answer } = await pressed([need('n1', 'Finance'), need('n2', 'Finance')], 300);
    expect(root.querySelectorAll('[data-testid="fund-offer"]')).toHaveLength(1);
    expect(by('dialog-save')).toBeNull();
    await press('fund-offer-take');
    const sent = http.expectOne(SPEND);
    expect(sent.request.body).toEqual({ needIds: ['n1', 'n2'], consent: { missing: 300, fromGeneral: true, generalBelowZero: false } });
    sent.flush({ made: [{ id: 'd1', number: 'EXP_1', docType: 'Expense', status: 'Approved', needIds: ['n1', 'n2'] }], refused: [] });
    await settle();
    expect(await answer).toEqual({ made: 1, refused: {} });
  });

  it('short only by the time of the press: the money is asked about first, and the goods wait for the answer', async () => {
    await pressed([need('n3', 'Issue'), need('n1', 'Finance')], null);
    await press('dialog-save');
    http.expectNone(ISSUE);
    http.expectOne(SPEND).flush(asError(200), refused);
    await settle();
    expect(by('fund-offer')).not.toBeNull();
    http.expectNone(ISSUE);
    await press('fund-offer-decline');
    expect([by('fund-offer'), by('press-left-out')!.textContent!.includes('رصيد الصندوق لا يكفي')]).toEqual([null, true]);
    await press('dialog-save');
    http.expectNone(SPEND);
    http.expectOne(ISSUE).flush({ made: [], refused: [] });
  });

  it('«ليس الآن» with money needs alone closes the window with nothing made', async () => {
    const { answer } = await pressed([need('n1', 'Finance')], 300);
    await press('fund-offer-decline');
    expect(by('need-press-window')).toBeNull();
    expect(await answer).toBeNull();
    http.expectNone(SPEND);
  });

  it('«عكس» that leaves the fund short is asked about here, with the same reason', async () => {
    const fixture = TestBed.createComponent(NeedUndo);
    mount(fixture);
    const open = fixture.componentInstance.open(need('n1', 'Finance'));
    await settle();
    http.expectOne(`${UNDO}/preview`).flush({ documents: [{ id: 'd', docType: 'Expense', number: 'EXP_1' }], needs: [{ number: 'n1', amount: 500, hidden: false }], waitingNumber: null, finishes: true });
    await open;
    await settle();
    const area = by('undo-reason')!.querySelector('textarea')!;
    area.value = 'خطأ';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    await press('dialog-save');
    http.expectOne(UNDO).flush({ ...asError(500), canTakeRest: false, canGoBelowZero: true, reason: 'NotPayment' }, refused);
    await settle();
    expect(by('undo-error')).toBeNull();
    if (by('fund-offer-ask-below')) await press('fund-offer-ask-below');
    await press('fund-offer-below');
    expect(http.expectOne(UNDO).request.body).toEqual({ needId: 'n1', reason: 'خطأ', consent: { missing: 500, fromGeneral: false, generalBelowZero: false } });
  });
});
