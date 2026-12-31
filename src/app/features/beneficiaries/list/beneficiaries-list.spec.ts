import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { BeneficiariesListPage } from './beneficiaries-list';

const VIEW = 'Inventory.Beneficiaries.View';
const EXPORT = 'Inventory.Beneficiaries.Export';
const family = (id: string) => ({
  id, familyNumber: `BEN_${id}`, nameAr: `أسرة ${id}`, status: 'Active', membersCount: 2, head: null, standardAddress: {}, totals: {}, caseTypes: [], waits: [], lastAidOn: null,
});

/** association_docs#332: ticked families go to one file. The file of a family is for who may export it, so nobody else has a tick box. */
describe('BeneficiariesListPage: «تصدير» of the ticked families', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function opened(held: readonly string[]) {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)), employeeId: () => null } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
    const fixture = TestBed.createComponent(BeneficiariesListPage);
    const http = TestBed.inject(HttpTestingController);
    const settle = async (ms = 0): Promise<void> => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r, ms));
      fixture.detectChanges();
    };
    /** The page waits 250 ms for the typing to end, then reads the list and its counts. */
    const read = async (): Promise<void> => {
      await settle(300);
      http.match((r) => r.url === '/api/families').forEach((r) => r.flush([family('1'), family('2')], { headers: { 'X-Total-Count': '2' } }));
      http.match((r) => r.url === '/api/families/facets').forEach((r) => r.flush({ total: 2, facets: {} }));
      await settle();
    };
    await settle();
    await read();
    const el: HTMLElement = fixture.nativeElement;
    return { el, http, settle, read, ticks: () => [...el.querySelectorAll<HTMLInputElement>('[data-row-id] input[type="checkbox"]')] };
  }

  it('asks for one file in the order they were ticked, and opens no family', async () => {
    const { el, http, settle, ticks } = await opened([VIEW, EXPORT]);
    expect(el.querySelector('[data-testid="families-selected-export"]')).toBeNull();
    for (const t of ticks().reverse()) t.click();
    await settle();
    el.querySelector<HTMLButtonElement>('button[data-testid="families-selected-export"]')!.click();
    await settle();
    el.querySelector<HTMLButtonElement>('ams-selection-bar [data-action-id="xlsx"]')!.click();
    expect(http.expectOne('/api/families/export').request.body).toEqual({ ids: ['2', '1'], format: 'xlsx' });
    expect(el.querySelector('tr.is-open')).toBeNull();
  });

  it('another list starts the choice again', async () => {
    const { el, settle, read, ticks } = await opened([VIEW, EXPORT]);
    ticks()[0].click();
    await settle();
    expect(el.querySelector('ams-selection-bar')!.textContent).toContain('1 محدد');
    el.querySelector<HTMLButtonElement>('[data-testid="ready-suspended"]')!.click();
    await read();
    expect([el.querySelector('ams-selection-bar'), ticks().some((t) => t.checked)]).toEqual([null, false]);
  });

  it('who may not export has nothing to tick', async () => {
    expect((await opened([VIEW])).ticks()).toEqual([]);
  });
});
