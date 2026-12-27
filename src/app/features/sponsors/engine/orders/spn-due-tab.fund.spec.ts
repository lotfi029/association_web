import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { SpnDueTab } from './spn-due-tab';

const row = {
  sponsorshipId: 's1', sponsorshipNumber: 'SPN_000001', sponsorshipNameAr: 'كفالة', assignmentId: 'a1', needId: 'n1', needNumber: 'SPD_000001', titleAr: 'مصروف',
  recipient: null, beneficiaryNameAr: null, day: '2026-12-01', kind: 'Cash', amount: 800, quantity: null, memberNameAr: null, funding: 'Member', isCashAlternative: false, fundId: 'f1',
};

/** association_docs#138: the engine's own fund figure is not the ledger's, and was shown to people who may not see the fund's money. */
describe('SpnDueTab and the fund', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('neither the tiles nor the window that prepares an order read or show a balance', async () => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => true } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
    const fixture = TestBed.createComponent(SpnDueTab);
    const host = fixture.nativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    const answered: string[] = [];
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r));
        for (const call of http.match(() => true)) {
          const url = call.request.url;
          answered.push(url);
          if (url.endsWith('/due')) call.flush({ to: '2026-12-26', total: 1, cashTotal: 800, heldTotal: 0, dueTotal: 800, rows: [row] });
          else if (url.endsWith('/money')) call.flush({ fundId: 'f1', fundNameAr: 'الكفالات', received: 700, spent: 77, pending: 0, balance: 623 });
          else call.flush([{ id: 'f1', nameAr: 'الكفالات' }]);
        }
      }
      fixture.detectChanges();
    };
    await settle();

    const fund = [...host.querySelectorAll('select')].find((s) => s.textContent!.includes('كل الصناديق'))!;
    fund.value = 'f1';
    fund.dispatchEvent(new Event('input'));
    fund.dispatchEvent(new Event('change'));
    await settle();
    expect(answered.filter((u) => u.endsWith('/due')).length).toBe(2);
    expect.soft([...host.querySelectorAll('[data-kpi]')].map((k) => k.getAttribute('data-kpi'))).toEqual(['total', 'cash', 'held', 'rows']);
    expect.soft(host.querySelector('[data-kpi="total"]')!.textContent).toContain('800.00');

    host.querySelector<HTMLInputElement>('input.ams-checkbox')!.click();
    await settle();
    host.querySelector<HTMLElement>('[data-testid="spn-due-order"] button')!.click();
    await settle();
    const dialog = document.querySelector('[data-testid="spn-order-create"]')!;
    expect(dialog.textContent).toContain('SPN_000001');
    expect.soft(dialog.textContent).not.toContain('623');
    expect(dialog.querySelector<HTMLButtonElement>('[data-testid="dialog-save"] button')!.disabled).toBe(false);
    expect(answered.filter((u) => u.endsWith('/money'))).toEqual([]);
  });
});
