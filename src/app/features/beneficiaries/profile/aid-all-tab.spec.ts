import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import type { FamilyAidItem } from '@data/beneficiaries/models/family-aid.model';
import type { MyWarehouseScope } from '@data/reference/models/reference.model';
import { ScopeStore } from '@data/reference/scope.store';
import { FamilyAidAllTab } from './aid-all-tab';

const NOTHING: MyWarehouseScope = { hasAll: false, canOperateAll: false, warehouses: [] };
const ONLY_A: MyWarehouseScope = { ...NOTHING, warehouses: [{ id: 'wh-a', code: null, nameAr: 'مخزن أ', isActive: true, canOperate: true }] };
const ALL: MyWarehouseScope = { ...NOTHING, hasAll: true };

const row = (over: Partial<FamilyAidItem>): FamilyAidItem => ({
  kind: 'Lending', id: 'row', openId: 'doc', number: 'LND-1', titleAr: 'كرسي متحرك', on: '2026-12-01', state: 'Open', outcomeAr: null, dueDate: null, warehouseId: null, need: null, ...over,
});

describe('FamilyAidAllTab: a row is a link only when the caller may open its page', () => {
  const scope = signal(ALL);
  let items: FamilyAidItem[];
  let denied: string[];
  let answer: (() => Observable<unknown>) | null;
  let scopeLoads: number;

  beforeEach(() => {
    scope.set(ALL);
    items = [];
    denied = [];
    answer = null;
    scopeLoads = 0;
    // ams-table asks for the screen's width; jsdom has no matchMedia.
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: BeneficiariesApiService, useValue: { aid: () => answer?.() ?? of({ items, totalCount: items.length }) } },
        { provide: PermissionService, useValue: { has: (p: string) => !denied.includes(p) } },
        { provide: ScopeStore, useValue: { warehouseScope: scope, ensureWarehouseScopeLoaded: () => scopeLoads++ } },
      ],
    });
  });

  async function show(...rows: FamilyAidItem[]): Promise<ComponentFixture<FamilyAidAllTab>> {
    items = rows;
    const fixture = TestBed.createComponent(FamilyAidAllTab);
    fixture.componentRef.setInput('familyId', 'fam');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }
  const hrefs = (fixture: ComponentFixture<FamilyAidAllTab>): (string | null)[] =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')].map((tr) => tr.querySelector('a')?.getAttribute('href') ?? null);

  const KINDS = [
    ['Lending', 'Inventory.Lending.View', '/inventory/lending?tab=lendings&open=doc'],
    ['Distribution', 'Inventory.StockEntries.View', '/inventory/documents/doc'],
  ] as const;

  for (const [kind, permission, href] of KINDS) {
    it(`${kind}: linked in the caller's warehouse, plain text in another or when the API names none`, async () => {
      scope.set(ONLY_A);
      const fixture = await show(row({ kind, id: '1', warehouseId: 'wh-a' }), row({ kind, id: '2', warehouseId: 'wh-b' }), row({ kind, id: '3' }));
      expect(hrefs(fixture)).toEqual([href, null, null]);
    });

    it(`${kind}: loads the warehouse scope, and is linked once it arrives`, async () => {
      scope.set(NOTHING);
      const fixture = await show(row({ kind, warehouseId: 'wh-a' }));
      expect(scopeLoads).toBeGreaterThan(0);
      expect(hrefs(fixture)).toEqual([null]);
      scope.set(ALL);
      fixture.detectChanges();
      expect(hrefs(fixture)).toEqual([href]);
    });

    it(`${kind}: no link without ${permission}, whatever the warehouses`, async () => {
      denied = [permission];
      expect(hrefs(await show(row({ kind, warehouseId: 'wh-a' })))).toEqual([null]);
    });
  }

  it('a need and a sponsorship need no warehouse scope', async () => {
    scope.set(NOTHING);
    const need = { status: 'Draft', kind: 'Issue', turn: 'Now', tags: [], missing: [] } as never;
    const fixture = await show(row({ kind: 'Need', id: '1', state: 'Draft', need }), row({ kind: 'Sponsorship', id: '2', state: 'Delivered' }));
    expect(hrefs(fixture)).toEqual(['/beneficiaries/needs/doc', '/sponsorships/doc']);
    expect(scopeLoads).toBe(0);
  });

  it('a sponsorship is plain text for who may not read sponsorships', async () => {
    denied = ['Beneficiaries.Sponsorships.View'];
    expect(hrefs(await show(row({ kind: 'Sponsorship', state: 'Delivered' })))).toEqual([null]);
  });

  it('a retry after a failure shows the loading look, not the old failure', async () => {
    answer = () => throwError(() => new Error('down'));
    const fixture = await show();
    const has = (what: string): boolean => (fixture.nativeElement as HTMLElement).querySelector(what) !== null;
    expect(has('ams-load-error')).toBe(true);
    const pending = new Subject<unknown>();
    answer = () => pending;
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-testid="load-retry"] button')!.click();
    fixture.detectChanges();
    expect([has('ams-loading'), has('ams-load-error')]).toEqual([true, false]);
    pending.next({ items: [row({})], totalCount: 1 });
    pending.complete();
    await fixture.whenStable();
    fixture.detectChanges();
    expect([has('ams-loading'), has('tbody tr')]).toEqual([false, true]);
  });
});
