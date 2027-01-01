import { HttpErrorResponse } from '@angular/common/http';
import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ScopeStore } from '@data/reference/scope.store';
import { DEVICES, request, REQUESTS, unit } from './device.fixture';
import { LENDINGS, loan, openScreen, Rows } from './lending.fixture';
import { LendingLendingsTab } from './lendings-tab';
import { LendingNowTab } from './now-tab';
import { LendingRetirementTab } from './retirement-tab';
import { LendingUnitsTab } from './units-tab';

const warehouse = (id: string, nameAr: string) => ({ id, code: null, nameAr, isActive: true, canOperate: true, isKitchenStore: false });
const BOTH = { hasAll: true, canOperateAll: true, warehouses: [warehouse('w1', 'المخزن الرئيسي'), warehouse('w2', 'مخزن الفرع')] };

const TABS: readonly [tab: string, screen: Type<unknown>, url: string, row: unknown][] = [
  ['units', LendingUnitsTab, DEVICES, unit(1)],
  ['dash', LendingNowTab, LENDINGS, loan(1)],
  ['lendings', LendingLendingsTab, LENDINGS, loan(1)],
  ['retirement', LendingRetirementTab, REQUESTS, request(1)],
];

/** association_docs#324: after a link or a reload the page is there before the warehouse chosen at the top is known. */
describe.each(TABS)('the page of the address in lending, tab %s', (tab, screen, url, row) => {
  const address = `/inventory/lending?tab=${tab}&page=2&pageSize=20`;
  const router = () => TestBed.inject(Router).url;

  async function open() {
    const mine = new Subject<object>();
    const opened = await openScreen(screen, {
      query: `?tab=${tab}&page=2&pageSize=20`, mine, answer: (req) => (req.url === url ? new Rows([row], 60) : undefined),
    });
    /** The list's own reads (its counts read one row): the page, 0-based, and the warehouse. */
    const reads = () => opened.calls.filter((c) => c.url === url && c.params.get('pageSize') !== '1').map((c) => [c.params.get('page'), c.params.get('warehouseId')]);
    return { ...opened, mine, reads };
  }

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('ams.scope.warehouse.e1', 'w2');
  });
  // The specs that run after it in the same browser have the same person.
  afterEach(() => localStorage.clear());

  it('is kept when the warehouse comes late, and the list is read once, for that warehouse', async () => {
    const { mine, settle, reads, rows } = await open();
    mine.next(BOTH);
    mine.complete();
    await settle();
    expect(router()).toBe(address);
    expect(reads()).toEqual([['1', 'w2']]);
    expect(rows()).toHaveLength(1);
  });

  it('is dropped when the person chooses another warehouse', async () => {
    const { mine, settle, reads } = await open();
    mine.next(BOTH);
    mine.complete();
    await settle();
    TestBed.inject(ScopeStore).selectWarehouse('w1');
    await settle();
    expect(router()).toBe(`/inventory/lending?tab=${tab}&pageSize=20`);
    expect(reads().at(-1)).toEqual(['0', 'w1']);
  });

  it('is kept when the warehouses could not be read, and the list shows what it has of all of them', async () => {
    const { mine, settle, reads, rows } = await open();
    expect(reads()).toEqual([]);
    mine.error(new HttpErrorResponse({ status: 500 }));
    await settle();
    expect(router()).toBe(address);
    expect(reads()).toEqual([['1', null]]);
    expect(rows()).toHaveLength(1);
  });
});
