import { describe, expect, it } from 'vitest';
import { NO_FILTERS, filterParams, filtersToView, readFilters, viewToFilters } from './register-filters';

/** A view saved on the page before the list moved to the shared layout, with every filter it had set. */
const EVERY_FILTER =
  'accountId=A1&categoryId=C1&from=2026-12-01&fundId=F1&needsAction=true&needsReview=true&partyId=S1&partyType=Sponsor&search=%D8%AA%D8%A8%D8%B1%D8%B9&source=Needs&status=Approved&to=2026-12-25&type=Expense';

describe('the filters of «الحركات»', () => {
  it('opens each built-in view of the page before, and gives its query back', () => {
    const month = { from: '2026-12-01', to: '2026-12-25' };
    const views: readonly (readonly [string, object])[] = [
      ['needsAction=true', { needsAction: true }],
      ['', {}],
      ['from=2026-12-01&to=2026-12-25&type=Income', { ...month, type: 'Income' }],
      ['from=2026-12-01&to=2026-12-25&type=Expense', { ...month, type: 'Expense' }],
    ];
    for (const [query, set] of views) {
      expect(viewToFilters(query)).toEqual({ ...NO_FILTERS, ...set });
      expect(filtersToView(viewToFilters(query))).toBe(query);
    }
  });

  it('opens a saved view with every filter set, and gives its query back', () => {
    expect(viewToFilters(EVERY_FILTER)).toEqual({
      type: 'Expense',
      status: 'Approved',
      source: 'Needs',
      fundId: 'F1',
      accountId: 'A1',
      categoryId: 'C1',
      from: '2026-12-01',
      to: '2026-12-25',
      search: 'تبرع',
      needsReview: true,
      needsAction: true,
      partyType: 'Sponsor',
      partyId: 'S1',
    });
    expect(filtersToView(viewToFilters(EVERY_FILTER))).toBe(EVERY_FILTER);
  });

  it('drops a value it does not know, and a sponsor or a family without its id', () => {
    expect(viewToFilters('type=Gift&status=Open&source=Payroll&needsReview=1&partyType=Family&other=x')).toEqual(NO_FILTERS);
    expect(viewToFilters('partyType=Association&partyId=S1')).toEqual({ ...NO_FILTERS, partyType: 'Association' });
  });

  it('names every filter in the address, null when it is not set', () => {
    expect(readFilters(() => null)).toEqual(NO_FILTERS);
    expect(Object.values(filterParams(NO_FILTERS)).every((v) => v === null)).toBe(true);
    expect(filterParams({ ...NO_FILTERS, fundId: 'F1', needsReview: true })).toMatchObject({ fundId: 'F1', needsReview: 'true', type: null });
  });
});
