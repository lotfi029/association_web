import type { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

/** `util -> util` only (G1's boundary) — `HttpClient` is an Angular framework type, not one of
 * this repo's own `src/app/**` elements, so importing it here doesn't cross that boundary; this
 * file still never constructs or injects an `HttpClient` itself, only accepts one the caller
 * already has. */
export interface CsvColumn<T> {
  readonly header: string;
  readonly value: (row: T) => string | number | null | undefined;
}

const UTF8_BOM = '﻿';

/** Builds a CSV string (CRLF line endings, `"`-quoted cells containing a comma/quote/newline) with
 * a leading UTF-8 BOM — the one thing that makes Excel open Arabic text correctly instead of
 * mis-guessing Windows-1256/1252, per plan §3.5's own export requirement. */
export function rowsToCsv<T>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string {
  const header = columns.map((column) => escapeCsvCell(column.header)).join(',');
  const lines = rows.map((row) => columns.map((column) => escapeCsvCell(column.value(row))).join(','));
  return UTF8_BOM + [header, ...lines].join('\r\n');
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Triggers a browser download of `csv` as `filename`, via a throwaway `<a download>` + object
 * URL — no server round trip beyond whatever already produced `csv`. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/**
 * M0. Report export mechanics only — plan §3.5: "pulls rows with `export=true&pageSize=5000`...
 * the button only shows with the `*.Reports.Export` permission." The permission check is the
 * caller's own job (a `*Reports.Export` check before even rendering the export button); this
 * function never checks one, it only does the fetch-and-download mechanics once the caller has
 * already decided the button should exist.
 *
 * Not exercised by anything in M0 — no report screens exist until M8 — built now as the shared
 * mechanic every report screen calls later, per the plan's own §3.5 UI-component list.
 */
export async function exportReportCsv<T>(
  http: HttpClient,
  endpoint: string,
  columns: readonly CsvColumn<T>[],
  filename: string,
  extraParams: Record<string, string | number | boolean> = {},
): Promise<void> {
  const rows = await firstValueFrom(
    http.get<readonly T[]>(endpoint, { params: { ...extraParams, export: true, pageSize: 5000 } }),
  );
  downloadCsv(filename, rowsToCsv(rows, columns));
}
