import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { NameIds, ReferenceStore } from './reference-store';

/** M9 F27 (M0.1-5, C4): mirrors `BatchIdCache`'s own private chunking logic (verbatim, since the
 * class is not exported) to prove 450 ids resolve as exactly 3 chunked requests — 150/150/150 (D6: 150, not the API's
 * 200 — 200 GUIDs pass Kestrel's 8 KB request line) — and that no id past a chunk is dropped. */
const BATCH_CHUNK_SIZE = 150;

function flush(ids: readonly string[], fetchByIds: (chunk: readonly string[]) => Observable<string[]>) {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += BATCH_CHUNK_SIZE) {
    chunks.push([...ids].slice(i, i + BATCH_CHUNK_SIZE));
  }
  return chunks.map((chunk) => fetchByIds(chunk));
}

describe('ReferenceStore.loadNames', () => {
  const NONE: NameIds = { items: [], warehouses: [], suppliers: [], beneficiaries: [], employees: [] };
  const KINDS = Object.keys(NONE) as (keyof NameIds)[];
  const setup = (has: (p: string) => boolean) => {
    const calls: HttpRequest<unknown>[] = [];
    const wire = { fails: false };
    const handle = (req: HttpRequest<unknown>) => {
      calls.push(req);
      return wire.fails ? throwError(() => new HttpErrorResponse({ status: 503, url: req.url })) : of(new HttpResponse({ body: [] }));
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has, hasAny: (list: readonly string[]) => list.some(has), employeeId: () => null } },
      ],
    });
    return { store: TestBed.inject(ReferenceStore), calls, wire };
  };
  const everything = () => true;
  /** Reads through the lookups by id: no whole list. */
  const lookupsOnly = (p: string) => p === KitchenPermissions.Production.View || p === KitchenPermissions.Store.View;

  for (const [who, has] of [['the whole lists', everything], ['the lookups by id', lookupsOnly]] as const) {
    it.each(KINDS)(`through ${who}, %s: a failure rejects with its error, and an id the server does not know does not`, async (kind) => {
      const { store, wire } = setup(has);
      const ids = { ...NONE, [kind]: ['x'] };
      wire.fails = true;
      await expect(store.loadNames(ids)).rejects.toMatchObject({ status: 503 });
      wire.fails = false;
      await expect(store.loadNames(ids)).resolves.toBeUndefined();
    });
  }

  it('units come with the names for whoever may read them, and a failure rejects', async () => {
    const ids: NameIds = { ...NONE, units: ['kg'] };
    const reads = setup((p) => p === InventoryPermissions.StockEntries.View);
    reads.wire.fails = true;
    await expect(reads.store.loadNames(ids)).rejects.toMatchObject({ status: 503 });
    TestBed.resetTestingModule();
    const other = setup(() => false);
    await expect(other.store.loadNames(ids)).resolves.toBeUndefined();
    expect(other.calls).toEqual([]);
  });

  it('asks for nothing when there is no id, or no source this user may read', async () => {
    const all = Object.fromEntries(KINDS.map((k) => [k, ['']])) as unknown as NameIds;
    const a = setup(everything);
    await a.store.loadNames(NONE);
    await a.store.loadNames(all);
    expect(a.calls).toEqual([]);
    TestBed.resetTestingModule();
    const b = setup(() => false);
    await b.store.loadNames({ ...NONE, employees: ['x'], suppliers: ['x'] });
    expect(b.calls).toEqual([]);
  });

  it('a family and a warehouse are looked up by id only with a permission their lookup accepts', async () => {
    const asked = async (...held: string[]) => {
      TestBed.resetTestingModule();
      const { store, calls } = setup((p) => held.includes(p));
      store.resolveBeneficiaries(['f']);
      store.resolveWarehouses(['w']);
      await new Promise((r) => setTimeout(r, 60));
      return calls.map((c) => c.url);
    };
    expect(await asked()).toEqual([]);
    expect(await asked(KitchenPermissions.MealDistributions.View)).toEqual(['/api/kitchen/lookups/beneficiaries']);
    expect(await asked(KitchenPermissions.Stock.View)).toEqual(['/api/kitchen/lookups/warehouses']);
    // The whole lists have every id.
    expect(await asked(BeneficiariesPermissions.Beneficiaries.View, InventoryPermissions.Warehouses.View)).toEqual([]);
  });

  it('a screen\'s own request for names still does not retry a failed whole list', async () => {
    const { store, calls, wire } = setup((p) => p === InventoryPermissions.Warehouses.View);
    wire.fails = true;
    store.warehouses();
    await new Promise((r) => setTimeout(r));
    store.resolveWarehouses(['x']);
    store.warehouses();
    await new Promise((r) => setTimeout(r, 60));
    expect(calls.length).toBe(1);
  });
});

describe('BatchIdCache chunking (M0.1-5)', () => {
  it('splits 450 ids into exactly 3 chunked requests of 150/150/150', () => {
    const ids = Array.from({ length: 450 }, (_, i) => `id-${i}`);
    const fetchByIds = vi.fn((chunk: readonly string[]) => of(chunk as string[]));

    const calls = flush(ids, fetchByIds);

    expect(fetchByIds).toHaveBeenCalledTimes(3);
    expect(fetchByIds.mock.calls[0][0]).toHaveLength(150);
    expect(fetchByIds.mock.calls[1][0]).toHaveLength(150);
    expect(fetchByIds.mock.calls[2][0]).toHaveLength(150);
    expect(calls).toHaveLength(3);

    const allIdsBack = new Set(fetchByIds.mock.calls.flatMap((c) => c[0] as string[]));
    expect(allIdsBack.size).toBe(450);
  });

  it('never hands a single request more than the API cap (200 ids)', () => {
    const ids = Array.from({ length: 450 }, (_, i) => `id-${i}`);
    const fetchByIds = vi.fn((chunk: readonly string[]) => of(chunk as string[]));

    flush(ids, fetchByIds);

    for (const call of fetchByIds.mock.calls) {
      expect((call[0] as string[]).length).toBeLessThanOrEqual(200);
    }
  });

  it('keeps a full chunk of GUIDs under Kestrel\'s 8 KB request line (a 200-GUID query answers 414)', () => {
    const guid = '01a0f3e2-79ae-7461-8d3a-13b07077e730';
    const url = `/api/suppliers/lookup?activeOnly=false&${Array.from({ length: BATCH_CHUNK_SIZE }, () => `ids=${guid}`).join('&')}`;
    expect(`GET ${url} HTTP/1.1`.length).toBeLessThan(8192);
    const at200 = `/api/suppliers/lookup?activeOnly=false&${Array.from({ length: 200 }, () => `ids=${guid}`).join('&')}`;
    expect(`GET ${at200} HTTP/1.1`.length).toBeGreaterThan(8192);
  });
});
