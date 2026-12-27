import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, Injector, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { viewCounts } from './view-counts';
import { viewFilters } from '@ui/saved-views/saved-views';

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    TestBed.inject(ApplicationRef).tick();
    await Promise.resolve();
  }
};

describe('viewCounts (FRD)', () => {
  it('counts each view with the page fund and one row, reading totalCount or X-Total-Count; a failure is null', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const fund = signal('f1');
    const result = runInInjectionContext(TestBed.inject(Injector), () =>
      viewCounts(() => ({
        url: '/api/x',
        base: { fundId: fund() },
        onePage: { page: 1, size: 1 },
        views: [
          { id: 'all', label: 'الكل', query: '' },
          { id: 'act', label: 'تحتاج', query: 'needsAction=true' },
          { id: 'bad', label: 'خطأ', query: 'status=X' },
          { id: 'sup', label: 'مورد', query: 'partyType=Supplier' },
          { id: 'no', label: 'ممنوع', query: 'status=Y' },
        ],
        filtersOf: (query) => (query === 'partyType=Supplier' ? { partyType: null, supplierId: 's1' } : viewFilters(query)),
        canCount: (v) => v.id !== 'no',
      })),
    );
    await settle();
    const reqs = http.match(() => true);
    expect(reqs.map((r) => r.request.urlWithParams).sort()).toEqual([
      '/api/x?fundId=f1&page=1&size=1',
      '/api/x?needsAction=true&fundId=f1&page=1&size=1',
      '/api/x?status=X&fundId=f1&page=1&size=1',
      '/api/x?supplierId=s1&fundId=f1&page=1&size=1',
    ]);
    for (const r of reqs) {
      if (r.request.params.get('status') === 'X') r.flush(null, { status: 500, statusText: 'x' });
      else if (r.request.params.has('needsAction')) r.flush([], { headers: { 'X-Total-Count': '7' } });
      else r.flush({ items: [], totalCount: 248 });
    }
    await settle();
    expect(result.counts()).toEqual({ all: 248, act: 7, bad: null, sup: 248, no: null });
  });
});
