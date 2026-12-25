import { toCsv } from '@core/csv/csv';
import type { ReportCellVm, ReportSectionVm, ReportTableVm } from '@ui/report-shell/report-view-model';
import { plainText } from '@util/date';

/** One figure of the report, with where it stands. */
interface FigureRow {
  readonly section: string;
  readonly table: string;
  readonly record: string;
  readonly code: string;
  readonly name: string;
  readonly value: string;
}

/**
 * A report in sections as one CSV, a figure a row, since its tables do not share their columns: «القسم», «الجدول», the row's name
 * and number, what the figure is and the figure. It is made from the cells the screen shows, so money the reader may not see is
 * «—» here too. The bidi marks around a date are for the screen only.
 */
export function sectionsCsv(sections: readonly ReportSectionVm[]): string {
  const rows = sections.flatMap((s) => [
    ...(s.metrics ?? []).flatMap((m): FigureRow[] => {
      const row = { section: s.title, table: '', record: '', code: '' };
      return [{ ...row, name: m.label, value: m.value }, ...(m.detail ? [{ ...row, name: `${m.label}: تفصيل`, value: m.detail }] : [])];
    }),
    ...s.tables.flatMap((t) => tableRows(s.title, t)),
    ...(s.notes ?? []).map((n) => ({ section: s.title, table: '', record: '', code: '', name: 'ملاحظة', value: n })),
  ]);
  const column = (header: string, key: keyof FigureRow) => ({ header, value: (r: FigureRow) => plainText(r[key]) });
  return toCsv(rows, [
    column('القسم', 'section'),
    column('الجدول', 'table'),
    column('السجل', 'record'),
    column('الرقم', 'code'),
    column('البيان', 'name'),
    column('القيمة', 'value'),
  ]);
}

function tableRows(section: string, t: ReportTableVm): readonly FigureRow[] {
  const [first, ...rest] = t.columns;
  const table = t.title ?? '';
  const cell = (row: unknown, key: string): ReportCellVm => t.cell?.(row, key) ?? { text: '' };
  const total = t.footer;
  return [
    ...t.rows.flatMap((row) => {
      const name = cell(row, first.key);
      return rest.map((c) => ({ section, table, record: name.text, code: name.code ?? '', name: c.label, value: cell(row, c.key).text }));
    }),
    ...(total ? rest.filter((c) => total[c.key]).map((c) => ({ section, table, record: total[first.key] ?? '', code: '', name: c.label, value: total[c.key] })) : []),
  ];
}