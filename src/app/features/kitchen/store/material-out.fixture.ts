import { type Provider, signal } from '@angular/core';
import type { KitchenReturnSummary, KitchenStoreItem, MaterialQtyValue, MaterialWriteOffSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { handOutProviders } from '../meals-out/hand-out.fixture';

/** The records of the «الصادر» specs; the API itself is faked at the HTTP edge. */
export const RETURNS = '/api/kitchen/returns';
export const WRITE_OFFS = '/api/kitchen/write-offs';
export const STORE = '/api/kitchen/store';
export const LINES = '/api/kitchen/production-lines';
export const WAREHOUSES = '/api/kitchen/lookups/warehouses';

export const SEES_RETURNS = 'Kitchen.MaterialReturns.View';
export const MAKES_RETURNS = 'Kitchen.MaterialReturns.Confirm';
export const SEES_WRITE_OFFS = 'Kitchen.MaterialWriteOffs.View';
export const WRITES_OFF = 'Kitchen.MaterialWriteOffs.Create';
export const CONFIRMS = 'Kitchen.MaterialWriteOffs.Confirm';
const SEES_STORE = 'Kitchen.Stock.View';
export const SEES_LINES = 'Kitchen.Production.View';
/** What the seeded roles hold of what leaves the store (`KitchenRoleSeeder.cs`). */
export const COOK: readonly string[] = [SEES_STORE, SEES_LINES, SEES_RETURNS, SEES_WRITE_OFFS, WRITES_OFF];
export const MANAGER: readonly string[] = [...COOK, MAKES_RETURNS, CONFIRMS, 'Kitchen.MaterialReturns.Delete', 'Kitchen.MaterialWriteOffs.Delete'];

/** An id as the API makes them (UUIDv7): the time is its first 12 hex digits. */
export function idAt(iso: string, n = 1): string {
  const ms = Date.parse(iso).toString(16).padStart(12, '0');
  return `${ms.slice(0, 8)}-${ms.slice(8)}-7000-8000-${String(n).padStart(12, '0')}`;
}

export function item(over: Partial<MaterialQtyValue> = {}): MaterialQtyValue {
  return { itemId: 'i1', itemNameAr: 'بصل', qty: 4, value: null, ...over };
}

export function materialReturn(over: Partial<KitchenReturnSummary> = {}): KitchenReturnSummary {
  return {
    id: idAt('2026-12-20T09:00:00Z'), number: 'KRT_000004', lineId: null, lineNumber: null, targetWarehouseId: 'wh1', reason: 'زائد عن الحاجة', status: 'Confirmed',
    transferDocumentId: 't1', transferDocumentNumber: 'ST_000031', confirmedAtUtc: '2026-12-20T09:00:00Z', lines: [item()], ...over,
  };
}

export function writeOff(over: Partial<MaterialWriteOffSummary> = {}): MaterialWriteOffSummary {
  return {
    id: idAt('2026-12-21T09:00:00Z'), number: 'KMW_000007', lineId: null, lineNumber: null, reason: 'Spoiled', notes: null, status: 'Draft',
    saDocumentId: null, saDocumentNumber: null, confirmedAtUtc: null, lines: [item({ itemId: 'i2', itemNameAr: 'طماطم', qty: 2.5 })], ...over,
  };
}

export function storeItem(over: Partial<KitchenStoreItem> = {}): KitchenStoreItem {
  return { itemId: 'i1', itemNameAr: 'بصل', qty: 10, rate: null, value: null, attributed: 7, shared: 3, inTransit: 0, ...over };
}

export function outProviders(held: readonly string[]): Provider[] {
  const warehouses = new Map([['wh1', { id: 'wh1', code: 'W1', nameAr: 'المخزن الرئيسي', isActive: true }]]);
  return [...handOutProviders(held), { provide: ReferenceStore, useValue: { warehouses: signal(warehouses), resolveWarehouses: () => undefined } }];
}
