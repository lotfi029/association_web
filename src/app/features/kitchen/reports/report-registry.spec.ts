import { describe, expect, it } from 'vitest';
import { sortKeysOf } from '@ui/report-shell/report-column';
import { type KitchenReportCtx, KITCHEN_REPORT_GROUPS, KITCHEN_REPORTS, findKitchenReport, mayRunKitchenReport } from './report-registry';

/** The keys the server takes (it refuses any other with 400), written out here and not read from the columns. */
describe('KITCHEN_REPORTS the server sorts', () => {
  const keys = (has: (permission: string) => boolean) =>
    Object.fromEntries(KITCHEN_REPORTS.map((r) => [r.key, sortKeysOf(r, has)] as const).filter(([, k]) => k));

  it('every row report, by each of its columns', () => {
    expect(keys(() => true)).toEqual({
      'production-cost': ['meal', 'status', 'date', 'servings', 'est', 'actual', 'per', 'estPer', 'waste', 'extras', 'overhead', 'variance'],
      materials: ['meal', 'item', 'planned', 'received', 'shared', 'returned', 'net', 'consumed', 'wasted', 'released', 'retained'],
      'production-time': ['meal', 'status', 'planned', 'ready', 'first', 'last', 'runs', 'hours', 'produced', 'perHour', 'delay'],
      'cost-per-serving': ['meal', 'lines', 'servings', 'min', 'avg', 'max', 'est', 'variance'],
      transfers: ['item', 'status', 'line', 'sent', 'received', 'loss', 'lossValue', 'reason', 'at'],
      'meal-waste': ['meal', 'date', 'batch', 'line', 'qty', 'reason', 'value'],
      'write-offs': ['item', 'date', 'line', 'reason', 'status', 'qty', 'value'],
      returns: ['item', 'date', 'line', 'status', 'qty', 'value', 'doc'],
      'store-stock': ['item', 'store', 'qty', 'attributed', 'shared', 'rate', 'value'],
      extras: ['item', 'date', 'line', 'meal', 'kind', 'qty', 'reason', 'charge', 'status', 'value'],
    });
  });

  it('the money columns only for who sees the money', () => {
    const all = keys(() => true);
    const without = keys((p) => p !== 'Kitchen.Costing.View');
    const hidden = Object.fromEntries(Object.entries(all).map(([r, k]) => [r, k!.filter((x) => !without[r]!.includes(x))]));
    expect(hidden).toEqual({
      'production-cost': ['est', 'actual', 'per', 'estPer', 'waste', 'extras', 'overhead', 'variance'],
      materials: [],
      'production-time': [],
      'cost-per-serving': ['min', 'avg', 'max', 'est', 'variance'],
      transfers: ['lossValue'],
      'meal-waste': ['value'],
      'write-offs': ['value'],
      returns: ['value'],
      'store-stock': ['rate', 'value'],
      extras: ['value'],
    });
  });
});

/** UIA-R [W5]: `requires` is static and equals the filters marked required; every report is a row report or a table set. */
describe('KITCHEN_REPORTS', () => {
  it('requires equals the filters marked required', () => {
    for (const r of KITCHEN_REPORTS) {
      const required = r.filters.filter((f) => f.required).map((f) => f.param);
      expect([...r.requires].sort(), r.key).toEqual(required.sort());
    }
  });
  it('has the summary, the KV2 reports and the five FIX-K3 reports, each with columns, tables or sections', () => {
    expect(KITCHEN_REPORTS.map((r) => r.route).sort()).toEqual(
      [
        'overview', 'cost-per-serving', 'distribution', 'expiry', 'materials', 'production-cost',
        'production-time', 'transfers', 'meal-waste', 'write-offs', 'returns', 'store-stock', 'extras',
      ].sort(),
    );
    for (const r of KITCHEN_REPORTS) expect([r.columns, r.tables, r.sections].filter(Boolean).length, r.key).toBe(1);
  });
  it('the summary runs with either permission of its read, every other report with «عرض تقارير المطبخ»', () => {
    const runs = (permission: string) => KITCHEN_REPORTS.filter((r) => mayRunKitchenReport(r, (p) => p === permission)).map((r) => r.key);
    expect(runs('Kitchen.Dashboard.View')).toEqual(['overview']);
    expect(runs('Kitchen.Production.View')).toEqual(['overview']);
    expect(runs('Kitchen.Reports.View')).toEqual(KITCHEN_REPORTS.map((r) => r.key).filter((k) => k !== 'overview'));
  });
  it('«صرف الوجبات» calls the sponsor «الكفيل», and a line without one «بلا كفيل»', () => {
    const report = findKitchenReport('distribution')!;
    expect(report.description).toContain('وحسب الكفيل');
    const table = report.tables!.find((t) => t.title === 'حسب الكفيل')!;
    const sponsor = table.columns.find((c) => c.key === 'sponsor')!;
    expect(sponsor.label).toBe('الكفيل');
    expect(sponsor.value({ sponsorNameAr: null }, {} as KitchenReportCtx)).toBe('بلا كفيل');
  });
  it('a table links only to a report there is', () => {
    const links = KITCHEN_REPORTS.flatMap((r) => [...(r.tables ?? []), ...(r.sections ?? []).flatMap((s) => s.tables)]).flatMap((t) => t.link ?? []);
    expect(links.map((l) => l.report)).toEqual(['expiry']);
    for (const l of links) expect(findKitchenReport(l.report), l.report).toBeDefined();
  });
  it('the stock of the kitchen store leads with the item, its store after it', () => {
    const report = KITCHEN_REPORTS.find((r) => r.key === 'store-stock')!;
    expect(report.columns!.map((c) => c.label).slice(0, 3)).toEqual(['الصنف', 'المخزن', 'الرصيد']);
  });
});

/** The catalog lists the reports under these headings, in this order. */
describe('KITCHEN_REPORT_GROUPS', () => {
  it('puts each report under its heading', () => {
    const listed = KITCHEN_REPORT_GROUPS.map((g) => [g, KITCHEN_REPORTS.filter((r) => r.group === g).map((r) => r.key)]);
    expect(listed).toEqual([
      ['الملخص', ['overview']],
      ['الإنتاج', ['production-cost', 'materials', 'production-time', 'cost-per-serving', 'extras']],
      ['الوجبات', ['distribution', 'expiry', 'meal-waste']],
      ['المواد والمخزن', ['transfers', 'write-offs', 'returns', 'store-stock']],
    ]);
  });
});
