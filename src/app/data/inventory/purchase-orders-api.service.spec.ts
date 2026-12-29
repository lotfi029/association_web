import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { PurchaseOrdersApiService } from './purchase-orders-api.service';

describe('the orders that wait for each supplier', () => {
  it('asks for at most 100 suppliers a call, and gives the answers as one list', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const ids = Array.from({ length: 150 }, (_, i) => `s${i}`);
    let got: readonly { readonly supplierId: string; readonly count: number }[] | undefined;
    TestBed.inject(PurchaseOrdersApiService).awaitingBySupplier(ids).subscribe((rows) => (got = rows));

    const calls = http.match((r) => r.url === '/api/inventory/purchase-orders/awaiting-by-supplier');
    expect(calls.map((c) => c.request.params.getAll('supplierIds')!.length)).toEqual([100, 50]);
    calls[0].flush([{ supplierId: 's0', count: 2 }]);
    expect(got).toBeUndefined();
    calls[1].flush([{ supplierId: 's120', count: 1 }]);
    expect(got).toEqual([{ supplierId: 's0', count: 2 }, { supplierId: 's120', count: 1 }]);
    http.verify();
  });
});
