import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { DetailPage, DetailRouteData } from './detail-page';

const ID = '0193a000-0000-7000-8000-000000000042';
/** The kitchen PO page's guard (features/kitchen-store/po-page.ts `KITCHEN_PO_PAGE_READ`; `layout` may not import it). */
const KITCHEN_READ = ['Kitchen.Purchases.Receive', 'Kitchen.Purchases.Manage', 'Kitchen.MaterialRequests.Submit'] as const;

@Component({ selector: 'app-stub-drawer', template: `<p class="stub">{{ rowId() }} {{ row()?.nameAr }} {{ side() }}</p>` })
class StubDrawer {
  readonly rowId = input<string | null>(null);
  readonly row = input<{ nameAr: string } | null>(null);
  readonly side = input<string>('');
}

@Component({ template: '' })
class AskingDrawer {
  readonly rowId = input<string | null>(null);
  mayLeave(): boolean {
    return false;
  }
}

function setup(data: Partial<DetailRouteData>, held: readonly string[]) {
  const route = {
    snapshot: { data: { title: 'مورد', pageId: 'sups', tabId: 'list', numberKey: 'nameAr', idInput: 'rowId', read: () => '/api/list', drawer: () => Promise.resolve(StubDrawer), ...data }, paramMap: { get: () => ID } },
    paramMap: of({ get: () => ID }),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: ActivatedRoute, useValue: route },
      { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
    ],
  });
  const router = TestBed.inject(Router);
  const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  const fixture = TestBed.createComponent(DetailPage);
  fixture.detectChanges();
  return { fixture, http: TestBed.inject(HttpTestingController), navigate, el: fixture.nativeElement as HTMLElement };
}

async function flushTicks(fixture: { whenStable: () => Promise<unknown>; detectChanges: () => void }) {
  await fixture.whenStable();
  fixture.detectChanges();
}

/** SFW: the record pages «فتح كصفحة» opens - the number «—» while loading, the list-pick read, the page's own guard. */
describe('DetailPage (SFW)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('reads «—» while loading, then the record’s name', async () => {
    const { fixture, http, el } = setup({ numberKey: 'nameAr', read: (id) => `/api/x/${id}` }, ['Inventory.Suppliers.View']);
    expect(el.querySelector('[data-testid="detail-number"]')?.textContent?.trim()).toBe('—');
    http.expectOne(`/api/x/${ID}`).flush({ id: ID, nameAr: 'مورد الخضار' });
    await flushTicks(fixture);
    expect(el.querySelector('[data-testid="detail-number"]')?.textContent?.trim()).toBe('مورد الخضار');
  });

  it.each([
    ['one that asks', AskingDrawer, false],
    ['one that does not', StubDrawer, true],
  ] as const)('leaving: the hosted record answers - %s', async (_, drawer, leaves) => {
    const { fixture, http } = setup({ drawer: () => Promise.resolve(drawer) }, ['Inventory.Suppliers.View']);
    http.expectOne('/api/list').flush([]);
    await flushTicks(fixture);
    expect(fixture.componentInstance.mayLeave()).toBe(leaves);
  });

  it('on a page frame: the title is in its top, the record in its content, and the record still answers for leaving', async () => {
    const { fixture, http, el } = setup({ frame: true, drawer: () => Promise.resolve(StubDrawer) }, ['Inventory.Suppliers.View']);
    http.expectOne('/api/list').flush({ nameAr: 'مورد الخضار' });
    await flushTicks(fixture);
    expect(el.querySelector('.ams-frame__top [data-testid="detail-page"] h1')?.textContent).toBe('مورد');
    expect(el.querySelector('.ams-frame__body .stub')).not.toBeNull();
    expect(fixture.componentInstance.mayLeave()).toBe(true);
  });

  it('pick: reads the whole list and hands the matching row to the drawer', async () => {
    const { fixture, http, el } = setup({ pick: { rowInput: 'row' }, inputs: { side: 'kitchen' } }, ['Inventory.Suppliers.View']);
    http.expectOne('/api/list').flush([
      { id: 'other', nameAr: 'غيره' },
      { id: ID, nameAr: 'مورد الخضار' },
    ]);
    await flushTicks(fixture);
    await flushTicks(fixture);
    expect(el.querySelector('[data-testid="detail-number"]')?.textContent?.trim()).toBe('مورد الخضار');
    expect(el.querySelector('.stub')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(`${ID} مورد الخضار kitchen`);
  });

  it('pick: no matching row reads as not found', async () => {
    const { fixture, http, el } = setup({ pick: { rowInput: 'row' } }, ['Inventory.Suppliers.View']);
    http.expectOne('/api/list').flush([{ id: 'other', nameAr: 'غيره' }]);
    await flushTicks(fixture);
    expect(el.textContent).toContain('غير موجود أو خارج نطاقك.');
    expect(el.querySelector('.stub')).toBeNull();
  });

  it('anyOf replaces the list tab’s guard: the tab alone is not enough', () => {
    const { navigate, http } = setup({ pageId: 'ksupply', tabId: 'purchase-orders', anyOf: KITCHEN_READ }, ['Kitchen.Store.View']);
    expect(navigate).toHaveBeenCalledWith('/not-authorized', { replaceUrl: true });
    http.expectNone('/api/list');
  });

  it('anyOf: one of its permissions opens the page', () => {
    const { navigate, http } = setup({ pageId: 'ksupply', tabId: 'purchase-orders', anyOf: KITCHEN_READ }, ['Kitchen.Purchases.Receive']);
    expect(navigate).not.toHaveBeenCalled();
    http.expectOne('/api/list');
  });
});
