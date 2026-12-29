import { describe, expect, it } from 'vitest';
import {
  DOC_GATES,
  DOC_TABS,
  DOC_TYPES,
  canCreateDoc,
  docStatusPill,
  docTypeOfTab,
  docTypeText,
  docVerb,
  docWait,
  flowSteps,
  parseSerials,
  poRemaining,
  primaryWarehouse,
  receiveProblem,
  serialsProblem,
  warehouseFields,
} from './document-rules';
import type { DocumentSummary } from '@data/inventory/models/document.model';
import { INV3_BASELINE } from '@data/inventory/inv3-baseline';
import * as catalog from '@core/permissions/permissions';

describe('INV3-W2 document rules', () => {
  it('maps every type to its tab and back', () => {
    for (const t of DOC_TYPES) expect(docTypeOfTab(DOC_TABS[t])).toBe(t);
    expect(docTypeOfTab('all')).toBeNull();
    expect(docTypeOfTab(null)).toBeNull();
  });

  it('gates every type with catalog permissions (R2), the API DocTypes.For shape', () => {
    const flat = (o: unknown): string[] => (typeof o === 'string' ? [o] : Object.values(o as object).flatMap(flat));
    const known = new Set(flat(catalog));
    for (const t of DOC_TYPES) for (const p of Object.values(DOC_GATES[t])) expect(known.has(p), `${t} ${p}`).toBe(true);
    expect(DOC_GATES.StockAdjustment.cancel).toBe('Inventory.StockCounts.Submit');
    const has = (p: string) => p === 'Inventory.StockEntries.Create';
    expect(DOC_TYPES.filter((t) => canCreateDoc(t, has))).toEqual(['PurchaseReceipt', 'StockIssue', 'StockTransfer']);
  });

  it('names the warehouse field each type uses (OB / PR / SA target, SI source, ST both)', () => {
    expect(warehouseFields('OpeningBalance')).toEqual({ source: false, target: true });
    expect(warehouseFields('StockAdjustment')).toEqual({ source: false, target: true });
    expect(warehouseFields('StockIssue')).toEqual({ source: true, target: false });
    expect(warehouseFields('StockTransfer')).toEqual({ source: true, target: true });
    expect(primaryWarehouse({ docType: 'StockIssue', sourceWarehouseId: 's', targetWarehouseId: null })).toBe('s');
    expect(primaryWarehouse({ docType: 'PurchaseReceipt', sourceWarehouseId: null, targetWarehouseId: 't' })).toBe('t');
  });

  it('reads statuses, returns and the two-step flow like the prototype', () => {
    expect(docStatusPill('InTransit')).toEqual({ variant: 'warning', label: 'في الطريق' });
    expect(docStatusPill('Draft').label).toBe('مسودة');
    expect(docTypeText({ docType: 'PurchaseReceipt', isReturn: false, receiptKind: 'Donation' })).toBe('استلام تبرع عيني');
    expect(docTypeText({ docType: 'PurchaseReceipt', isReturn: true, receiptKind: 'Purchase' })).toBe('مرتجع للمورد');
    expect(flowSteps(true).map((s) => s.status)).toEqual(['Draft', 'InTransit', 'Submitted']);
    expect(flowSteps(false).map((s) => s.status)).toEqual(['Draft', 'Submitted']);
  });

  it('knows exactly the API action words (inv3-baseline)', () => {
    expect([...INV3_BASELINE.documentActions].sort()).toEqual(['amend', 'cancel', 'delete', 'dispatch', 'edit', 'receive', 'return', 'submit']);
  });
});

describe('a finished document', () => {
  it('is «منفَّذ», whichever way it got there', () => {
    expect(docStatusPill('Submitted')).toEqual({ variant: 'success', label: 'منفَّذ' });
    expect(flowSteps(true).map((s) => s.label)).toEqual(['مسودة', 'في الطريق', 'منفَّذ']);
    expect(flowSteps(false).map((s) => s.label)).toEqual(['مسودة', 'منفَّذ']);
  });
});

describe('what a document waits for', () => {
  const doc = (over: Partial<DocumentSummary>): DocumentSummary =>
    ({ docType: 'StockIssue', status: 'Draft', isReturn: false, blockedReason: null, nextAction: null, ...over }) as DocumentSummary;

  it.each([
    ['PurchaseReceipt', 'استلام'],
    ['StockIssue', 'صرف'],
    ['StockTransfer', 'تحويل'],
    ['StockAdjustment', 'تسوية'],
    ['OpeningBalance', 'تسجيل الرصيد'],
  ] as const)('a ready draft (%s) has the button that names what will happen: %s', (docType, label) => {
    expect(docWait(doc({ docType, nextAction: 'submit' }))).toEqual({ text: null, step: { action: 'submit', label } });
  });

  it('«إرسال» is only the first step of a two-step transfer', () => {
    expect(docWait(doc({ docType: 'StockTransfer', nextAction: 'dispatch' }))?.step?.label).toBe('إرسال');
    for (const docType of DOC_TYPES) for (const isReturn of [true, false]) expect(docVerb({ docType, isReturn })).not.toBe('إرسال');
  });

  it('a return says that a return is made', () => {
    expect(docWait(doc({ docType: 'PurchaseReceipt', isReturn: true, nextAction: 'submit' }))?.step?.label).toBe('تنفيذ المرتجع');
  });

  it('a draft that cannot be finished says the reason of the server, with the way to complete it for who may', () => {
    const blockedReason = 'المستند بلا بنود.';
    expect(docWait(doc({ blockedReason, nextAction: 'edit' }))).toEqual({ text: blockedReason, step: { action: 'edit', label: 'إكمال البيانات' } });
    expect(docWait(doc({ blockedReason }))).toEqual({ text: blockedReason, step: null });
  });

  it('a transfer on its way waits for its receipt', () => {
    expect(docWait(doc({ docType: 'StockTransfer', status: 'InTransit', nextAction: 'receive' }))).toEqual({ text: null, step: { action: 'receive', label: 'استلام' } });
  });

  it('without a step of the reader it still says what it waits for', () => {
    expect(docWait(doc({}))).toEqual({ text: 'ينتظر التنفيذ', step: null });
    expect(docWait(doc({ docType: 'StockTransfer', status: 'InTransit' }))).toEqual({ text: 'ينتظر الاستلام', step: null });
  });

  it('a finished or a cancelled document waits for nothing', () => {
    expect(docWait(doc({ status: 'Submitted' }))).toBeNull();
    expect(docWait(doc({ status: 'Cancelled' }))).toBeNull();
  });
});

it('a return is in the warehouse its goods leave, or come back to', () => {
  expect(primaryWarehouse({ docType: 'PurchaseReceipt', sourceWarehouseId: 's', targetWarehouseId: null })).toBe('s');
  expect(primaryWarehouse({ docType: 'StockIssue', sourceWarehouseId: null, targetWarehouseId: 't' })).toBe('t');
});

describe('W2b rules', () => {
  it('receive needs a reason only when a line is short', () => {
    expect(receiveProblem([{ lineId: 'a', qty: 10, received: 10 }], '')).toBeNull();
    expect(receiveProblem([{ lineId: 'a', qty: 10, received: 8 }], '')).toBe('اذكر سبب العجز.');
    expect(receiveProblem([{ lineId: 'a', qty: 10, received: 8 }], 'كسر')).toBeNull();
    expect(receiveProblem([{ lineId: 'a', qty: 10, received: 11 }], '')).toBe('لا تزيد الكمية المستلمة على المُرسَلة.');
    expect(receiveProblem([{ lineId: 'a', qty: 10, received: null }], '')).toBe('أدخل الكمية المستلمة لكل سطر.');
  });

  it('serials: one per unit, no duplicates, none with auto numbering', () => {
    expect(parseSerials('A1\nA2, A3\n\n')).toEqual(['A1', 'A2', 'A3']);
    expect(serialsProblem(true, null, 3)).toBeNull();
    expect(serialsProblem(false, ['A1', 'A2'], 3)).toContain('لا يساوي');
    expect(serialsProblem(false, ['A1', 'A1'], 2)).toBe('رقم تسلسلي مكرر.');
    expect(serialsProblem(false, ['A1', 'A2'], 2)).toBeNull();
  });

  it('PO remaining is quantity minus received, never below zero', () => {
    expect(poRemaining({ quantity: 10, receivedQuantity: 4 })).toBe(6);
    expect(poRemaining({ quantity: 10, receivedQuantity: 12 })).toBe(0);
  });
});

