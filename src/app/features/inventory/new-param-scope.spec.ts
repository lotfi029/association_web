import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { DocumentQuickCreate } from './documents/list/document-quick-create';
import { DocumentsListPage } from './documents/list/documents-list';
import { LendingLendingsTab } from './lending/lendings-tab';

const MINE = '/api/inventory/warehouses/mine';
const SCOPE = { hasAll: false, canOperateAll: false, warehouses: [{ id: 'w1', code: null, nameAr: 'المخزن الرئيسي', isActive: true, canOperate: true, isKitchenStore: false }] };
const permissions = { has: () => true, hasAny: () => true, employeeId: () => 'e1' };

/** The two screens that open a warehouse form from the address: their window must find the person's warehouses there. The
 * list around the window is left out; the warehouses are the real store over a held-back answer. */
const SCREENS: readonly [name: string, page: Type<unknown>, url: string, open: string][] = [
  ['stock documents', DocumentsListPage, '/page?tab=si&new=1&type=StockIssue', 'startOpen()'],
  ['lending', LendingLendingsTab, '/page?tab=lendings&new=1', 'wizardOpen()'],
];

describe.each(SCREENS)('`?new=1` on %s', (_name, page, url, open) => {
  let harness: RouterTestingHarness;
  const pass = async (ms = 0): Promise<void> => {
    harness.detectChanges();
    await vi.advanceTimersByTimeAsync(ms);
    harness.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
  };
  const selected = (): string | null | undefined => harness.routeNativeElement!.querySelector('[data-testid="window"]')?.getAttribute('data-warehouse');

  beforeEach(async () => {
    vi.useFakeTimers();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'page', component: page }]),
        { provide: PermissionService, useValue: permissions },
        { provide: ReferenceStore, useValue: {} },
      ],
    });
    const scope = page === DocumentsListPage ? 'scopeStore' : 'scope';
    TestBed.overrideComponent(page, {
      set: { imports: [], styles: [], styleUrl: undefined, templateUrl: undefined, template: `@if (${open}) { <p data-testid="window" [attr.data-warehouse]="${scope}.selectedWarehouseId() ?? 'none'"></p> }` },
    });
    harness = await RouterTestingHarness.create(url);
  });
  afterEach(() => vi.useRealTimers());

  it('starts the load of the warehouses and opens only when they are in, however long it takes', async () => {
    await pass(5000);
    const mine = TestBed.inject(HttpTestingController).expectOne(MINE);
    expect(selected()).toBeUndefined();
    mine.flush(SCOPE);
    await pass();
    expect(selected()).toBe('w1');
    expect(TestBed.inject(Router).url).not.toContain('new=1');
  });

  it('opens as well when their read failed', async () => {
    await pass();
    TestBed.inject(HttpTestingController).expectOne(MINE).flush(null, { status: 500, statusText: 'x' });
    await pass();
    expect(selected()).toBe('none');
  });
});

describe('the create window of a stock document', () => {
  it('does not say «no warehouse is assigned» when their read failed', async () => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const failed = signal(true);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ReferenceStore, useValue: { searchSuppliers: async () => [], suppliers: () => new Map(), activeWarehouses: () => new Map(), warehouses: () => new Map() } },
        { provide: ScopeStore, useValue: { warehouseScope: () => ({ warehouses: [] }), selectedWarehouseId: () => null, ensureWarehouseScopeLoaded: () => undefined, warehouseScopeError: failed } },
      ],
    });
    const fixture = TestBed.createComponent(DocumentQuickCreate);
    fixture.componentRef.setInput('type', 'StockIssue');
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    await fixture.whenStable();
    const said = (): string => (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(said()).toContain('تعذّر تحميل المخازن');
    expect(said()).not.toContain('لا يوجد مخزن مسند إليك');
    failed.set(false);
    fixture.detectChanges();
    expect(said()).toContain('لا يوجد مخزن مسند إليك');
  });
});
