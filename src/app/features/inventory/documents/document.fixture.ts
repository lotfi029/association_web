import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { type Provider, signal } from '@angular/core';
import { onTestFinished } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import type { DocumentDetail, DocumentLine, DocumentPreview, DocumentPreviewRow, DocumentSummary } from '@data/inventory/models/document.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';

/** The stock documents of the specs and the services around them; the API itself is faked at the HTTP edge. */
export const DOC_ID = '0193a000-0000-7000-8000-000000000237';
export const DOC_URL = `/api/inventory/documents/${DOC_ID}`;
export const MAIN = '0193a000-0000-7000-8000-0000000000a1';
export const BRANCH = '0193a000-0000-7000-8000-0000000000a2';
export const FAMILY = '0193a000-0000-7000-8000-0000000000f1';
export const VENDOR = '0193a000-0000-7000-8000-0000000000e1';
export const RICE = '0193a000-0000-7000-8000-0000000000b1';
export const OIL = '0193a000-0000-7000-8000-0000000000b2';
/** A «صنف عهدة». */
export const CHAIR = '0193a000-0000-7000-8000-0000000000b3';
const KG = 'kg';
export const BAG = 'bag';
/** A category of items («قسم»). */
export const FOOD = '0193a000-0000-7000-8000-0000000000c1';
const PIECE = 'piece';

const E = 'Inventory.StockEntries';
export const VIEW: readonly string[] = [`${E}.View`];
/** What the seeded roles hold of the documents. */
export const KEEPER: readonly string[] = [...VIEW, `${E}.Create`, `${E}.Submit`, `${E}.Receive`, `${E}.Cancel`, `${E}.Attach`, 'Inventory.PurchaseOrders.View'];
export const MANAGER: readonly string[] = [
  ...KEEPER, ...['StockCounts', 'OpeningBalances'].flatMap((e) => ['View', 'Create', 'Submit', 'Cancel'].map((a) => `Inventory.${e}.${a}`)),
];

export const summary = (over: Partial<DocumentSummary> = {}): DocumentSummary => ({
  id: DOC_ID, number: 'SI-2026-0007', docType: 'StockIssue', status: 'Draft', postingDate: '2026-12-25', sourceWarehouseId: MAIN, targetWarehouseId: null,
  receiptKind: null, supplierId: null, issueTo: 'Family', familyId: FAMILY, isReturn: false, returnAgainstId: null, amendedFromId: null, lineCount: 2,
  totalValue: null, createdByEmployeeId: null, createdAtUtc: '2026-12-25T08:00:00Z', submittedAtUtc: null, reason: null, blockedReason: null, nextAction: null, ...over,
});

export const line = (over: Partial<DocumentLine> = {}): DocumentLine => ({
  id: 'line-1', lineNo: 1, itemId: RICE, itemCode: 'RICE-01', itemNameAr: 'أرز', uomId: BAG, qty: 2, conversionFactor: 25, stockQty: 50, stockUomId: KG,
  rate: null, valuationRate: null, amount: null, systemQty: null, countedQty: null, difference: null, receivedQty: null, shortfall: null,
  returnAgainstLineId: null, purchaseOrderLineId: null, serialNumbers: null, unitIds: null, isLendable: false, notes: null, ...over,
});
export const oil = (over: Partial<DocumentLine> = {}): DocumentLine =>
  line({ id: 'line-2', lineNo: 2, itemId: OIL, itemCode: 'OIL-01', itemNameAr: 'زيت', uomId: KG, qty: 12, conversionFactor: 1, stockQty: 12, ...over });

export function detail(header: Partial<DocumentSummary> = {}, over: Partial<DocumentDetail> = {}): DocumentDetail {
  return {
    header: summary(header), beneficiaryId: null, purchaseOrderId: null, reason: header.reason ?? null, shortfallReason: null, referenceNumber: null, notes: null,
    cancelReason: null, twoStep: false, lines: [line(), oil()], attachments: [], allowedActions: [], version: '11', needs: null, ...over,
  };
}

export const effectRow = (over: Partial<DocumentPreviewRow> = {}): DocumentPreviewRow => ({
  itemId: RICE, warehouseId: MAIN, qtyBefore: 120, qtyChange: -50, qtyAfter: 70, rateBefore: 10, rateAfter: 10, valueBefore: 1200, valueChange: -500, valueAfter: 700, ...over,
});
export const effect = (over: Partial<DocumentPreview> = {}): DocumentPreview => ({ canSubmit: true, rows: [effectRow()], problems: [], adjustmentValue: null, lineProblems: [], lineBalances: [], ...over });

/** The API's refusal, as it sends it. */
export const refusal = (title: string, detailAr: string, status = 409) => ({ body: { type: 'about:blank', title, status, detail: detailAr }, options: { status, statusText: 'x' } });

export function documentProviders(held: readonly string[]): Provider[] {
  const has = (p: string): boolean => held.includes(p);
  const warehouse = (id: string, nameAr: string, requireReceiving = false) => [id, { id, code: id, nameAr, isActive: true, isKitchenStore: false, requireReceiving }] as const;
  const warehouses = new Map([warehouse(MAIN, 'المخزن الرئيسي'), warehouse(BRANCH, 'مخزن الفرع', true)]);
  const families = new Map([[FAMILY, { id: FAMILY, number: 'BEN_000007', fullNameAr: 'سعاد علي', isActive: true }]]);
  const suppliers = new Map([[VENDOR, { id: VENDOR, nameAr: 'مورد الحبوب', supplierType: 'Vendor', isActive: true }]]);
  const units = new Map([[KG, { id: KG, nameAr: 'كجم', allowsFractions: true }], [BAG, { id: BAG, nameAr: 'شيكارة', allowsFractions: false }], [PIECE, { id: PIECE, nameAr: 'قطعة', allowsFractions: false }]]);
  const item = (id: string, code: string, nameAr: string, stockUomId: string, isLendable = false) =>
    [id, { id, code, nameAr, stockUomId, unitNameAr: units.get(stockUomId)!.nameAr, allowsFractions: units.get(stockUomId)!.allowsFractions, isActive: true, kind: 'Plain', isLendable }] as const;
  const items = new Map([item(RICE, 'RICE-01', 'أرز', KG), item(OIL, 'OIL-01', 'زيت', KG), item(CHAIR, 'CHAIR-01', 'كرسي متحرك', PIECE, true)]);
  const nothing = (): void => undefined;
  return [
    provideHttpClient(),
    provideHttpClientTesting(),
    { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
    { provide: PermissionService, useValue: { has, hasAny: (ps: readonly string[]) => ps.some(has), employeeId: () => 'e1' } },
    {
      provide: ReferenceStore,
      useValue: {
        warehouses: signal(warehouses), activeWarehouses: signal(warehouses), beneficiaries: signal(families), activeBeneficiaries: signal(families),
        suppliers: signal(suppliers), units: signal(units), items: signal(items), activeItems: signal(items), categoryOptions: signal([{ value: FOOD, label: 'مواد غذائية' }]),
        canLookupSuppliers: signal(true), canNameBeneficiaries: signal(true), resolveItems: nothing, resolveSuppliers: nothing, resolveBeneficiaries: nothing,
        searchSuppliers: () => Promise.resolve([{ id: VENDOR, nameAr: 'مورد الحبوب', supplierType: 'Vendor', isActive: true }]),
      },
    },
    {
      provide: ScopeStore,
      useValue: {
        ensureWarehouseScopeLoaded: nothing, warehouseScopeLoaded: signal(true), warehouseScopeSettled: signal(true), warehouseScopeError: signal(false),
        selectedWarehouseId: signal<string | null>(null), canOperateWarehouse: () => true,
        warehouseScope: signal({ hasAll: true, canOperateAll: true, warehouses: [...warehouses.values()].map((w) => ({ ...w, canOperate: true })) }),
      },
    },
  ] as Provider[];
}

/** jsdom has no `matchMedia`; `phone` answers as a phone does, for that one test: the spec files of one worker share the window. */
export function screen(phone = false): void {
  window.matchMedia = ((q: string) => ({ matches: phone, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  if (phone) onTestFinished(() => screen());
}

/** The page as a person reads it: one space between words, without the marks that only set the direction. */
export const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/[\u200E\u200F\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();

/** What is on the screen, by its test id, its label or the words on it. */
export function reader(root: () => ParentNode, settle: () => Promise<void>) {
  const all = <T extends Element>(selector: string): T[] => [...root().querySelectorAll<T>(selector)];
  const byId = (id: string): HTMLElement | null => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const buttons = (): string[] => all<HTMLButtonElement>('button').map(words).filter(Boolean);
  return {
    all,
    byId,
    buttons,
    field: (label: string, nth = 0): HTMLInputElement => {
      const box = all<HTMLLabelElement>('label').filter((l) => words(l) === label).map((l) => root().querySelector<HTMLInputElement>(`[id="${l.htmlFor}"]`)).filter((b) => !!b)[nth];
      if (!box) throw new Error(`no field «${label}» (${nth})`);
      return box;
    },
    /** Presses the last button with these words: a window on top comes after what is under it. */
    press: async (name: string, nth = -1): Promise<void> => {
      const button = all<HTMLButtonElement>('button').filter((b) => words(b) === name).at(nth);
      if (!button) throw new Error(`no button «${name}» in ${buttons().join(' | ')}`);
      if (button.disabled) throw new Error(`«${name}» is off`);
      button.click();
      await settle();
    },
    type: async (input: HTMLInputElement, value: string): Promise<void> => {
      input.value = value;
      input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
      await settle();
    },
    /** Opens a search box and presses the first answer that has these words. */
    pick: async (label: string, option: string): Promise<void> => {
      const box = all<HTMLLabelElement>('label').filter((l) => words(l) === label).map((l) => root().querySelector<HTMLInputElement>(`[id="${l.htmlFor}"]`)).find((b) => !!b);
      if (!box) throw new Error(`no search box «${label}»`);
      box.dispatchEvent(new Event('focus'));
      box.dispatchEvent(new Event('input'));
      await new Promise((r) => setTimeout(r, 320)); // the box waits for the typing to stop
      await settle();
      const found = all('[role="option"]').find((o) => words(o).includes(option));
      if (!found) throw new Error(`no answer «${option}» in ${all('[role="option"]').map(words).join(' | ')}`);
      found.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      await settle();
    },
    /** A table as its rows of cells. */
    table: (id: string): string[][] => [...(byId(id)?.querySelectorAll('tr') ?? [])].map((r) => [...r.children].map(words)),
  };
}
