import type { AccountStatementRow } from '@data/finance/models/finance-report.model';
import { enumLabel } from '@util/enum-labels';

/** What stands for a movement whose document belongs to a fund the user may not see. */
export const OTHER_FUND = 'حركة من صندوق آخر';

/** One movement of an account as it is shown. */
export interface MovementView {
  readonly title: string;
  readonly kind: string;
  readonly number: string | null;
  /** The document to open; null for a starting balance and for another fund's movement. */
  readonly documentId: string | null;
}

/** A movement of a fund the user may not see keeps its type, date and amount only. */
export function movementView(row: AccountStatementRow): MovementView {
  const kind = enumLabel('ledgerEntryType', row.entryType);
  if (row.otherFund) return { title: OTHER_FUND, kind, number: null, documentId: null };
  return { title: row.counterpartyAr || row.categoryNameAr || kind, kind, number: row.number, documentId: row.transactionId };
}
