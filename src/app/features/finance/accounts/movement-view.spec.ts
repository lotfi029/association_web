import { describe, expect, it } from 'vitest';
import type { AccountStatementRow } from '@data/finance/models/finance-report.model';
import { movementView } from './movement-view';

const row = (patch: Partial<AccountStatementRow>): AccountStatementRow => ({
  ledgerEntryId: 'l1',
  date: '2026-12-20',
  entryType: 'Income',
  amount: 10,
  running: 10,
  transactionId: 't1',
  number: 'INC_0001',
  transactionType: 'Income',
  categoryNameAr: 'تبرعات',
  counterpartyAr: 'متبرع',
  reference: null,
  ...patch,
});

describe('a movement of an account', () => {
  it('is called by its party, else its category, and opens its document', () => {
    expect(movementView(row({}))).toMatchObject({ title: 'متبرع', number: 'INC_0001', documentId: 't1' });
    expect(movementView(row({ counterpartyAr: null })).title).toBe('تبرعات');
  });

  it('of a fund the user may not see is not named and opens nothing', () => {
    const hidden = row({ otherFund: true, transactionId: null, number: null, categoryNameAr: null, counterpartyAr: 'حركة من صندوق آخر' });
    const shown = { title: 'حركة من صندوق آخر', number: null, documentId: null };
    expect(movementView(hidden)).toMatchObject(shown);
    // Whatever else the row carries.
    expect(movementView({ ...hidden, counterpartyAr: 'اسم', transactionId: 't9', number: 'EXP_0009' })).toMatchObject(shown);
  });

  it('a starting balance has no document', () => {
    expect(movementView(row({ entryType: 'Opening', transactionId: null, number: null, categoryNameAr: null, counterpartyAr: null })).documentId).toBeNull();
  });
});
