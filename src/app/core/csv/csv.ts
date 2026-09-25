/**
 * M8. Client-side CSV export for every report's "تصدير CSV" button — no server-side CSV endpoint
 * exists (or is needed): the report query already returns JSON rows, `export=true` just raises the
 * page-size cap to 5000 server-side (INV-FIX-5/H6 / K10's own mirror). This file turns that JSON
 * page into a `.csv` file the browser downloads directly.
 *
 * The leading BOM constant below is not optional. Without it, Excel (unlike every other CSV
 * consumer) guesses the file's encoding from its own regional codepage instead of UTF-8, and
 * Arabic text renders as mojibake on first open. Every other listed consumer (LibreOffice, Google
 * Sheets, a plain text editor) already handles a bare UTF-8 file correctly; the BOM is purely an
 * Excel accommodation, harmless to everything else.
 */

export interface CsvColumn<TRow> {
  readonly header: string;
  readonly value: (row: TRow) => string | number | null | undefined;
}

const BOM = '﻿';

/** Escapes one CSV field per RFC 4180: wrap in quotes when the value contains a comma, quote, or
 * newline, doubling any embedded quote. M9 F11: a cell starting with `= + - @` is also prefixed
 * with a literal `'` first — Excel/Sheets treat a bare leading one of those four characters as a
 * formula, so an untrusted string field (a supplier/beneficiary name, a note) could otherwise
 * execute as a formula the moment the file is opened (CSV/formula injection). */
function escapeCell(value: string | number | null | undefined): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && /^[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv<TRow>(rows: readonly TRow[], columns: readonly CsvColumn<TRow>[]): string {
  const headerLine = columns.map((c) => escapeCell(c.header)).join(',');
  const dataLines = rows.map((row) => columns.map((c) => escapeCell(c.value(row))).join(','));
  return BOM + [headerLine, ...dataLines].join('\r\n');
}

/** Triggers a browser download of `content` as `filename` — a plain anchor-click download, no
 * server round-trip. */
export function downloadCsv(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  // M9 F11: revoking inside a `setTimeout` rather than synchronously right after `.click()` —
  // some browsers start the download asynchronously, and revoking the object URL before that
  // start has actually captured it can abort the download with the URL already invalidated.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
