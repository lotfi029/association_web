import { Component } from '@angular/core';
import { describe, expect, it } from 'vitest';
import type { LendingItemOverview } from '@data/inventory/models/lending.model';
import { unit } from '../../lending/device.fixture';
import { openScreen, View } from '../../lending/lending.fixture';
import { ItemLending } from './item-lending';

const overview: LendingItemOverview = {
  header: { itemId: 'p1', code: 'WC', nameAr: 'كرسي متحرك', itemGroupId: 'g1', itemGroupNameAr: null, variantValuesAr: [], defaultLoanDays: 30, totalValue: 0 },
  kpis: { total: 3, available: 3, onLoan: 0, overdue: 0, dueSoon: 0, openEnded: 0, underMaintenance: 0, pendingRetirement: 0, retired: 0, lost: 0, timesLent: 0, averageLoanDays: null },
  retirements: [{ id: 'r1', number: 'RTR_000001', status: 'Pending', statusAr: 'بانتظار التكهين', reason: 'Damaged', reasonAr: 'تالف', units: 1, requestedAtUtc: '2026-05-01T08:00:00Z', decidedAtUtc: null }],
  donors: [{ supplierId: null, supplierNameAr: null, units: 3, byStatus: { Available: 3 } }],
};

@Component({ imports: [ItemLending], template: `<app-item-lending itemId="p1" />` })
class Host {}

/** «العُهدة» of an item; only the wire is faked. */
describe('ItemLending', () => {
  it('counts and lists devices: «وحدة» is only a unit of measure', async () => {
    const { el, words, rows } = await openScreen(Host, { held: [View], answer: (req) => (req.url.endsWith('/overview') ? overview : req.url.includes('/lending/units') ? [unit(1)] : undefined) });
    expect(words(el)).toContain('كل الأجهزة');
    expect(rows().some((r) => r.includes('AST_000001'))).toBe(true);
    expect(words(el)).not.toMatch(/وحدة|وحدات/);
  });
});
