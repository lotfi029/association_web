import { describe, expect, it } from 'vitest';
import type { DocumentHeaderInput, DocType } from '@data/inventory/models/document.model';
import { missingData } from './draft-rules';

const header = (over: Partial<DocumentHeaderInput> = {}): DocumentHeaderInput => ({
  postingDate: '2026-12-29', sourceWarehouseId: null, targetWarehouseId: null, receiptKind: null, supplierId: null, issueTo: null, familyId: null, beneficiaryId: null,
  purchaseOrderId: null, reason: null, referenceNumber: null, notes: null, ...over,
});

describe('what the data of a document still needs', () => {
  it.each<[string, DocType, Partial<DocumentHeaderInput>, Record<string, string>]>([
    ['a purchase', 'PurchaseReceipt', { receiptKind: 'Purchase' }, { targetWarehouseId: 'اختر المخزن.', supplierId: 'اختر المورد.' }],
    ['a donation', 'PurchaseReceipt', { receiptKind: 'Donation', targetWarehouseId: 'a' }, { supplierId: 'اختر المتبرع.' }],
    ['an issue to a family', 'StockIssue', { issueTo: 'Family', sourceWarehouseId: 'a' }, { familyId: 'اختر الأسرة.' }],
    ['an issue inside', 'StockIssue', { issueTo: 'Internal', sourceWarehouseId: 'a', reason: '  ' }, { reason: 'اكتب سبب الصرف.' }],
    ['a transfer', 'StockTransfer', {}, { sourceWarehouseId: 'اختر المخزن.', targetWarehouseId: 'اختر المخزن.' }],
    ['a transfer to itself', 'StockTransfer', { sourceWarehouseId: 'a', targetWarehouseId: 'a' }, { targetWarehouseId: 'اختر مخزنًا آخر.' }],
    ['an opening balance with no date', 'OpeningBalance', { targetWarehouseId: 'a', postingDate: '' }, { postingDate: 'اكتب التاريخ.' }],
    ['a whole one', 'StockIssue', { issueTo: 'Internal', sourceWarehouseId: 'a', reason: 'مستلزمات المكتب' }, {}],
  ])('%s', (_name, type, over, missing) => {
    expect(missingData(type, header(over))).toEqual(missing);
  });
});
