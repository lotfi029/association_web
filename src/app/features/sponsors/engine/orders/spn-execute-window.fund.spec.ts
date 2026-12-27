import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { SpnExecuteWindow } from './spn-execute-window';

const EXECUTE = '/api/spn/orders/o1/execute';
const SHORT = {
  status: 409, title: 'Finance.FundShort', detail: '', fundName: 'صندوق الكفالات', has: 500, needed: 800, missing: 300, after: -300, canTakeRest: true, canGoBelowZero: false, reason: null,
  generalName: 'صندوق الخير العام', generalHas: 5000, generalAfter: 4700, generalBelowZero: false,
};

/** association_docs#157: an order posted at once from a fund that lacks the money. */
describe('SpnExecuteWindow and a short fund', () => {
  async function opened() {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => true } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
    const fixture = TestBed.createComponent(SpnExecuteWindow);
    let executed = 0;
    fixture.componentInstance.executed.subscribe(() => executed++);
    fixture.componentRef.setInput('orderId', 'o1');
    const http = TestBed.inject(HttpTestingController);
    const root = fixture.nativeElement as HTMLElement;
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r));
      }
      fixture.detectChanges();
    };
    await settle();
    http.expectOne('/api/spn/orders/o1/execute-check').flush({ total: 800, sponsorsAvailable: 800, shortfall: 0, associationAvailable: 0, canChargeAssociation: false, canPost: true, accounts: [{ id: 'a1', nameAr: 'البنك', available: 9000 }] });
    await settle();
    const press = async (id: string): Promise<void> => {
      root.querySelector<HTMLButtonElement>(`[data-testid="${id}"] button`)!.click();
      await settle();
    };
    const pick = async (id: string): Promise<void> => {
      const select = root.querySelector<HTMLSelectElement>('[data-testid="execute-account"] select')!;
      select.value = id;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
    };
    const refuse = async (): Promise<void> => {
      http.expectOne(EXECUTE).flush(SHORT, { status: 409, statusText: 'Conflict' });
      await settle();
    };
    await pick('a1');
    await press('dialog-save');
    await refuse();
    return { http, settle, press, pick, has: (id: string) => root.querySelector(`[data-testid="${id}"]`) !== null, executed: () => executed };
  }

  it('the rest from the general fund goes with the same order, once', async () => {
    const w = await opened();
    expect([w.has('fund-offer'), w.has('execute-error'), w.executed()]).toEqual([true, false, 0]);
    await w.press('fund-offer-take');
    const sent = w.http.expectOne(EXECUTE);
    expect(sent.request.body).toEqual({ choice: 'Own', reason: null, accountId: 'a1', consent: { missing: 300, fromGeneral: true, generalBelowZero: false } });
    sent.flush(null);
    await w.settle();
    expect([w.executed(), w.has('fund-offer')]).toEqual([1, false]);
  });

  it('«ليس الآن» sends nothing; without an account the order leaves a draft, so the question goes', async () => {
    const w = await opened();
    await w.press('fund-offer-decline');
    expect(w.has('fund-offer')).toBe(false);
    await w.press('dialog-save');
    w.http.expectOne(EXECUTE).flush(SHORT, { status: 409, statusText: 'Conflict' });
    await w.settle();
    await w.pick('');
    expect(w.has('fund-offer')).toBe(false);
    w.http.verify();
  });
});
