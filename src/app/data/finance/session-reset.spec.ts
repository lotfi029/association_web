import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { SessionResets } from '@core/auth/session-resets';
import { CategoryKindStore } from './category-kind.store';
import { LoanReadinessStore } from './loan-readiness.store';
import { LoanSetupStore } from './loan-setup.store';

const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};
const READINESS = { loanFundId: 'f-loan', inScope: true, activeAccounts: 1, availableBalance: 10, largestAccountAvailable: 10, activeProducts: 1, centersWithVillage: 1, activeProjects: 1 };

/** CR-WEB WEB-5 / LW-3: sign-out (`invalidateAll`) leaves nothing of the previous user, and a late load never writes. */
describe('session reset (WEB-5, LW-3)', () => {
  const perms = signal<readonly string[]>([]);
  let http: HttpTestingController;

  function setUp(permissions: readonly string[]): void {
    perms.set(permissions);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: (p: string) => perms().includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => perms().includes(p)), employeeId: () => 'emp-1' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  it('LoanReadinessStore: reset shows `loading`, then the next user\'s own read', async () => {
    setUp(['Finance.Loans.View']);
    const store = TestBed.inject(LoanReadinessStore);
    const app = TestBed.inject(ApplicationRef);
    app.tick();
    http.expectOne('/api/finance/loans/readiness').flush(READINESS);
    http.expectOne('/api/finance/loans/lookups/products').flush([{ id: 'p', amount: 1000 }]);
    await settle();
    expect(store.state()).toBe('ok');

    store.reset();
    app.tick();
    expect(store.state()).toBe('loading');
    expect(store.value()).toBeNull();
    http.expectOne('/api/finance/loans/readiness').flush({ ...READINESS, inScope: false });
    http.expectOne('/api/finance/loans/lookups/products').flush([]);
    await settle();
    expect(store.state()).toBe('noAccess');
  });

  it('LoanReadinessStore: reset fetches nothing without Loans.View (C-7)', async () => {
    setUp([]);
    const store = TestBed.inject(LoanReadinessStore);
    store.reset();
    TestBed.inject(ApplicationRef).tick();
    await settle();
    http.expectNone('/api/finance/loans/readiness');
    expect(store.state()).toBe('loading');
  });

  it('LoanSetupStore and CategoryKindStore: reset empties them and drops a load in flight', async () => {
    setUp(['Finance.Loans.View', 'Finance.Categories.View']);
    const setup = TestBed.inject(LoanSetupStore);
    const kinds = TestBed.inject(CategoryKindStore);
    void setup.ensureLoaded();
    kinds.ensureLoaded();
    const centers = http.expectOne((r) => r.url === '/api/finance/loans/setup/centers' || r.url.includes('centers'));
    const villages = http.expectOne((r) => r.url.includes('villages'));
    const projects = http.expectOne((r) => r.url.includes('projects'));
    const categories = http.expectOne((r) => r.url === '/api/finance/categories');

    setup.reset();
    kinds.reset();
    centers.flush([{ id: 'c1', nameAr: 'مركز', isActive: true }]);
    villages.flush([]);
    projects.flush([]);
    categories.flush([{ id: 'k1', kind: 'LoanPayout' }]);
    await settle();
    expect(setup.loaded()).toBe(false);
    expect(setup.centers()).toEqual([]);
    expect(kinds.kindOf('k1')).toBeNull();
  });

  it('SessionResets.resetAll (what ReferenceStore.invalidateAll calls) resets every created store', () => {
    setUp([]);
    const setup = TestBed.inject(LoanSetupStore);
    TestBed.inject(CategoryKindStore);
    setup.loaded.set(true);
    TestBed.inject(SessionResets).resetAll();
    expect(setup.loaded()).toBe(false);
  });
});
