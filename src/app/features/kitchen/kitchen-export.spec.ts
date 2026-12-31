import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { ProductionLinesList } from './lines/production-lines-list';
import { MealBatchesList } from './meals-out/meal-batches-list';
import { MealDistributionsList } from './meals-out/meal-distributions-list';
import { MealWasteList } from './meals-out/meal-waste-list';
import { MaterialOutList } from './store/material-out-list';
import { KitchenTransfersList } from './supply/kitchen-transfers-list';
import { MaterialRequestsList } from './supply/material-requests-list';

const at = '2026-12-24T08:00:00Z';
const row = (id: string) => ({
  id, documentId: id, number: `N-${id}`, displayNameAr: 'بند', nameAr: 'بند', mealNameAr: 'وجبة', mealId: 'm1', status: 'Draft', plannedDate: '2026-12-24', plannedServings: 5, producedServings: 0,
  remaining: 5, produced: 5, distributed: 0, wasted: 0, inWarehouse: 0, producedAtUtc: at, useByUtc: '2099-01-01T08:00:00Z', mode: 'Bulk', recipientNote: 'مسجد', requested: 5, dispatched: 0,
  delivered: 0, mealBatchId: 'b1', batchNumber: 'B-1', quantity: 2, reason: 'Spoiled', employeeId: null, sourceDistributionId: null, createdAtUtc: at, lineId: null, lineNumber: null,
  neededBy: '2026-12-24', sourceWarehouseId: null, materialRequestNumber: 'R-1', confirmedAtUtc: null, supplierNameAr: 'مورد', receivedQuantity: 0, lineCount: 1, lines: [],
});

/** association_docs#333 (the purchase orders: ../kitchen-store/kitchen-orders-page.spec.ts): each list of the kitchen's records ticks its rows and asks for one file of them. */
describe('«تصدير» in the lists of the kitchen', () => {
  afterEach(() => TestBed.resetTestingModule());

  it.each<[string, Type<unknown>, string, string, string, Partial<ReturnType<typeof row>>]>([
    ['lines', ProductionLinesList, 'Kitchen.Production.View', '/api/kitchen/production-lines', '/api/kitchen/production-lines', { status: 'Cancelled' }],
    ['kmr', MaterialRequestsList, 'Kitchen.MaterialRequests.View', '/api/kitchen/material-requests', '/api/kitchen/material-requests', {}],
    ['ktr', KitchenTransfersList, 'Kitchen.Deliveries.View', '/api/kitchen/transfers', '/api/kitchen/transfers', { status: 'InTransit' }],
    ['material-out', MaterialOutList, 'Kitchen.MaterialWriteOffs.View', '/api/kitchen/write-offs', '/api/kitchen/material-out', {}],
    ['kmb', MealBatchesList, 'Kitchen.Stock.View', '/api/kitchen/meal-batches', '/api/kitchen/meal-batches', { status: 'Available' }],
    ['kmd', MealDistributionsList, 'Kitchen.MealDistributions.View', '/api/kitchen/meal-distributions', '/api/kitchen/meal-distributions', {}],
    ['kmx', MealWasteList, 'Kitchen.MealWaste.View', '/api/kitchen/meal-waste', '/api/kitchen/meal-waste', {}],
  ])('%s', async (name, page, permission, reads, exports, own) => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: (p: string) => p === permission, hasAny: (all: readonly string[]) => all.includes(permission) } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
    const fixture = TestBed.createComponent(page);
    const http = TestBed.inject(HttpTestingController);
    const settle = async (): Promise<void> => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    const rows = ['1', '2'].map((id) => ({ ...row(id), ...own }));
    for (let i = 0; i < 4; i++) {
      await settle();
      http.match((r) => r.method === 'GET').forEach((r) => {
        if (r.cancelled) return;
        if (r.request.url.endsWith('/facets')) return r.flush({ total: 2, facets: { status: {} } });
        r.flush(r.request.url.split('?')[0] === reads ? rows : [], { headers: { 'X-Total-Count': '2' } });
      });
    }
    await settle();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector(`[data-testid="${name}-export"]`)).toBeNull();
    el.querySelectorAll<HTMLElement>('[data-row-id] [role="checkbox"]').forEach((t) => t.click());
    await settle();
    el.querySelector<HTMLButtonElement>(`button[data-testid="${name}-export"]`)!.click();
    await settle();
    // The sheet asks for the permission this reader has not.
    const formats = [...el.querySelectorAll<HTMLButtonElement>('[data-action-id]')];
    expect(formats.map((b) => b.getAttribute('data-action-id'))).toEqual(['pdf']);
    formats[0].click();
    const asked = http.expectOne(`${exports}/export`);
    const { ids, format } = asked.request.body as { ids: string[]; format: string };
    expect([asked.request.method, [...ids].sort(), format]).toEqual(['POST', ['1', '2'], 'pdf']);
  });
});
