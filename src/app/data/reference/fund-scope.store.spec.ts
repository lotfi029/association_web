import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { FundScopeStore } from './fund-scope.store';

const FUNDS = [
  { id: 'f-gen', code: 'GEN', nameAr: 'العام', kind: 'General', isActive: true },
  { id: 'f-kit', code: 'KIT', nameAr: 'المطبخ', kind: 'Kitchen', isActive: true },
];

/** W8: the header fund pick — «كل الصناديق» only with `Finance.Funds.AllFunds`, stored per employee, reset on sign-out. */
describe('FundScopeStore (W8)', () => {
  const perms = signal<readonly string[]>([]);
  let store: FundScopeStore;
  let http: HttpTestingController;

  function setUp(permissions: readonly string[]): void {
    perms.set(permissions);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: PermissionService,
          useValue: { has: (p: string) => perms().includes(p), employeeId: () => 'emp-1' },
        },
      ],
    });
    store = TestBed.inject(FundScopeStore);
    http = TestBed.inject(HttpTestingController);
  }

  async function load(): Promise<void> {
    store.ensureLoaded();
    http.expectOne('/api/finance/funds').flush(FUNDS);
    await Promise.resolve();
    await Promise.resolve();
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    http?.verify();
    TestBed.resetTestingModule();
  });

  it('never calls the API without Finance.Funds.View', () => {
    setUp([]);
    store.ensureLoaded();
    http.expectNone('/api/finance/funds');
    expect(store.ready()).toBe(true);
    expect(store.fundIdParam()).toBeNull();
  });

  it('defaults to «كل الصناديق» (null) with AllFunds, and remembers a pick per employee', async () => {
    setUp(['Finance.Funds.View', 'Finance.Funds.AllFunds']);
    await load();
    expect(store.selectedFundId()).toBeNull();
    store.select('f-kit');
    expect(localStorage.getItem('ams.scope.fund.emp-1')).toBe('f-kit');
    store.reset();
    expect(store.selectedFundId()).toBeNull();
    expect(store.loaded()).toBe(false);
    await load();
    expect(store.selectedFundId()).toBe('f-kit');
  });

  it('a form reads the funds again, and keeps the list and the pick until they arrive', async () => {
    setUp(['Finance.Funds.View', 'Finance.Funds.AllFunds']);
    await load();
    store.select('f-kit');
    store.refresh();
    expect(store.all().length).toBe(FUNDS.length);
    http.expectOne('/api/finance/funds').flush([...FUNDS, { ...FUNDS[0], id: 'f-new', parentFundId: 'f-gen' }]);
    await new Promise((r) => setTimeout(r));
    expect(store.all().some((f) => f.id === 'f-new')).toBe(true);
    expect(store.selectedFundId()).toBe('f-kit');
  });

  it('without AllFunds always picks one fund and refuses «all»', async () => {
    setUp(['Finance.Funds.View']);
    localStorage.setItem('ams.scope.fund.emp-1', 'all');
    await load();
    expect(store.selectedFundId()).toBe('f-gen');
    store.select(null);
    expect(store.selectedFundId()).toBe('f-gen');
    expect(store.fundIdParam()).toBe('f-gen');
  });
});
