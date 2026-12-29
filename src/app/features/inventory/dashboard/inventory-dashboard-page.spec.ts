import { HttpBackend, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryDashboardPage } from './inventory-dashboard-page';

const DASHBOARD = { stockValue: 1000, kitchenStoreValue: 0, belowMinimum: 7, donationsThisMonth: 0, donationsThisMonthValue: 0, inTransit: 0, draftsByType: {} };
const LOW = [{ itemId: 'i1', itemCode: 'IT1', itemNameAr: 'أرز', warehouseId: 'w1', warehouseNameAr: 'المخزن الرئيسي', qty: 2, minQty: 10, shortfall: 8 }];

/** «نظرة عامة» as a person sees it; only the server is answered here. */
describe('InventoryDashboardPage', () => {
  const open = async (held: readonly string[], dashboard: object = DASHBOARD) => {
    const has = (p: string) => held.includes(p);
    const answer = (req: HttpRequest<unknown>) => of(new HttpResponse({ body: req.url.endsWith('/low-stock') ? LOW : dashboard }));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle: answer } },
        { provide: PermissionService, useValue: { has, hasAny: (list: readonly string[]) => list.some(has) } },
      ],
    });
    const fixture = TestBed.createComponent(InventoryDashboardPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it.each([['Inventory.Stock.View'], ['Inventory.Reports.View']])('ticket 234: «عرض الكل» of the low items opens their report, for a holder of %s', async (permission) => {
    const low = (await open(['Inventory.Dashboard.View', permission])).querySelector('[data-testid="inv-low-stock"]')!;
    expect(low.textContent).toContain('أرز');
    const all = [...low.querySelectorAll('a')].find((a) => a.textContent!.trim() === 'عرض الكل');
    expect(all?.getAttribute('href')).toBe('/reports?m=inventory&r=low-stock');
  });

  it('ticket 249: a value the API holds back is «—», never 0; the counts stay', async () => {
    const held = { ...DASHBOARD, stockValue: null, kitchenStoreValue: null, donationsThisMonth: 3, donationsThisMonthValue: null };
    const said = (await open(['Inventory.Dashboard.View'], held)).textContent!.replace(/\s+/g, ' ');
    expect(said).toContain('بقيمة —');
    expect(said).not.toContain('0.00');
    expect(said).not.toContain('ج.م.');
  });
});
