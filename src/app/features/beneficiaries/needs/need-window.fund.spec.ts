import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { FinanceNamesStore } from '@data/reference/finance-names.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { NeedWindow } from './need-window';

const NEED = '/api/needs/n1';
const CHECK = `${NEED}/fund-check`;
const VIEW = 'Inventory.Beneficiaries.View';
const UPDATE = 'Inventory.Beneficiaries.Update';
const need = (over: Record<string, unknown> = {}) => ({
  id: 'n1', number: 'NED-2026-000001', familyId: 'fam', familyNameAr: 'أسرة', beneficiaryNameAr: null, kind: 'Finance', kindAr: 'مالي', status: 'Draft', statusAr: 'مسودة',
  statusDate: '2026-12-24', statusReason: null, priority: 'Normal', priorityAr: 'عادية', tags: [], missing: [], turn: 'Other', categoryAr: 'أجهزة', categoryPathAr: 'أجهزة',
  amount: null, accountId: null, expenseCategoryId: null, itemNameAr: null, quantity: null, unitNameAr: null, warehouseId: null, neededBy: null, description: null, notes: null,
  createdAtUtc: '2026-12-24T08:00:00Z', sourceExpenseLine: null, completedByDocType: null, completedByDocId: null, completedByDocNumber: null, ...over,
});
const hidden = { fundId: 'f1', fundNameAr: 'الزكاة', isActive: true, amount: null, balance: null, waiting: null, missing: null, enough: false };

/** association_docs#138: a money need's window says whether its fund covers it, while the need is still a draft. */
describe('NeedWindow and its fund', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function opened(over: Record<string, unknown> = {}) {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const held = [VIEW, UPDATE];
    const names = signal(new Map());
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
        { provide: ReferenceStore, useValue: { warehouses: names } },
        { provide: FinanceNamesStore, useValue: { accounts: names, categories: names } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
    const fixture = TestBed.createComponent(NeedWindow);
    fixture.componentRef.setInput('needId', 'n1');
    const http = TestBed.inject(HttpTestingController);
    const settle = async (): Promise<void> => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    const read = async (value: Record<string, unknown>): Promise<void> => {
      await settle();
      http.expectOne(NEED).flush({ need: need(value), documents: [], madeDocuments: [], stock: null });
      await settle();
    };
    await read(over);
    return { fixture, http, settle, read };
  }
  const notes = (): string[] => [...document.querySelectorAll('[data-testid="fund-note"]')].map((n) => n.textContent!.replace(/[\u2066-\u2069]/g, '').trim());

  it('without figures it says only that the fund is short, then reads again with the need', async () => {
    const { fixture, http, settle, read } = await opened();
    http.expectOne(CHECK).flush(hidden);
    await settle();
    expect(notes()).toEqual(['رصيد صندوق الزكاة لا يكفي الآن.']);
    fixture.componentInstance.reload();
    await read({});
    http.expectOne(CHECK).flush({ ...hidden, enough: true });
    await settle();
    expect(notes()).toEqual(['رصيد صندوق الزكاة يكفي.']);
  });

  it('nothing to check, or a failed read, leaves the window as it was', async () => {
    const { http, settle } = await opened();
    http.expectOne(CHECK).flush(null, { status: 500, statusText: 'Failed' });
    await settle();
    expect(notes()).toEqual([]);
    expect(document.querySelector('[data-testid="need-window-error"]')).toBeNull();
    expect(document.querySelector<HTMLButtonElement>('[data-testid="need-edit"] button')!.disabled).toBe(false);
  });

  it.each([{ kind: 'Issue' }, { status: 'Completed' }, { status: 'Cancelled' }])('asks nothing for %j', async (over) => {
    const { http } = await opened(over);
    http.expectNone(CHECK);
  });
});
