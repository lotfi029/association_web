import { describe, expect, it } from 'vitest';
import { dateRangeRoles } from './date-filters';

describe('dateRangeRoles (report من/إلى pairs → one ams-date-range)', () => {
  it('pairs adjacent from/to and fromDate/toDate date filters', () => {
    const roles = dateRangeRoles([
      { param: 'kitchenId', kind: 'kitchen', label: 'المطبخ' },
      { param: 'fromDate', kind: 'date', label: 'من تاريخ' },
      { param: 'toDate', kind: 'date', label: 'إلى تاريخ' },
      { param: 'from', kind: 'date', label: 'من' },
      { param: 'to', kind: 'date', label: 'إلى' },
    ]);
    expect(roles).toEqual({
      fromDate: { role: 'from', toParam: 'toDate', toLabel: 'إلى تاريخ' },
      toDate: { role: 'to' },
      from: { role: 'from', toParam: 'to', toLabel: 'إلى' },
      to: { role: 'to' },
    });
  });

  it('leaves a lone or non-adjacent date filter alone', () => {
    expect(dateRangeRoles([{ param: 'asOf', kind: 'date', label: 'في تاريخ' }])).toEqual({});
    expect(
      dateRangeRoles([
        { param: 'from', kind: 'date', label: 'من' },
        { param: 'fundId', kind: 'fund', label: 'الصندوق' },
        { param: 'to', kind: 'date', label: 'إلى' },
      ]),
    ).toEqual({});
  });
});
