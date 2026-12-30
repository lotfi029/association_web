import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

/**
 * W0 (web chain, docs/WEB-CHAIN-PLAN.md rule 6): server-side downloads — the Kitchen report CSVs (`/csv`), the Finance
 * reports (`?format=csv`, a UTF-8-with-BOM file) and attachments. The file is fetched as a blob through the
 * normal `HttpClient` (so the bearer token and the 401/429 interceptor still apply), and saved under the name the
 * server gives in `Content-Disposition` (RFC 6266 `filename*=UTF-8''…` first, then `filename=`), else `fallbackName`.
 *
 * The caller gates the button on the Export permission (never a 403); a failed download rejects with the
 * `HttpErrorResponse` so `ErrorDisplayService` can show the ProblemDetails `detail`.
 */
export async function downloadFile(
  http: HttpClient,
  url: string,
  options: { readonly params?: HttpParams | Record<string, string | number | boolean>; readonly fallbackName: string },
): Promise<void> {
  const response: HttpResponse<Blob> = await firstValueFrom(
    http.get(url, { params: options.params, observe: 'response', responseType: 'blob' }),
  );
  const name = fileNameFrom(response.headers.get('Content-Disposition')) ?? options.fallbackName;
  saveBlob(response.body ?? new Blob([]), name);
}

/** A file made from what is sent: the ids of the chosen documents do not fit an address. */
export async function downloadPosted(http: HttpClient, url: string, body: unknown, fallbackName: string): Promise<void> {
  const response: HttpResponse<Blob> = await firstValueFrom(http.post(url, body, { observe: 'response', responseType: 'blob' }));
  saveBlob(response.body ?? new Blob([]), fileNameFrom(response.headers.get('Content-Disposition')) ?? fallbackName);
}

/** The file name in a `Content-Disposition` header: `filename*=UTF-8''<percent-encoded>` wins over `filename=`. */
export function fileNameFrom(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*([^']*)''([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[2].trim().replace(/^"|"$/g, ''));
    } catch {
      // fall through to the plain form
    }
  }
  const plain = /filename\s*=\s*("?)([^";]+)\1/i.exec(header);
  return plain ? plain[2].trim() : null;
}

/** Saves `blob` as `name` with an anchor click; the object URL is revoked on the next tick (see `core/csv`). */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** What the Excel export (design B) prints above the table: the title and the label/value rows (the applied filters). */
export interface XlsxExportInfo {
  readonly title: string;
  readonly meta: readonly { readonly key: string; readonly value: string }[];
}

/** The query values that turn a server CSV report into the styled Excel sheet (`?format=xlsx`, API `XlsxExport`). */
export function xlsxParams(
  params: Readonly<Record<string, string | number | boolean>>,
  info: XlsxExportInfo,
): HttpParams {
  let p = new HttpParams({ fromObject: { ...params, format: 'xlsx', xlsxTitle: info.title } });
  for (const m of info.meta.slice(0, 20)) p = p.append('xlsxMeta', `${m.key}|${m.value}`);
  return p;
}

/** Sends a CSV the screen built itself to `POST /api/exports/xlsx` and saves the styled sheet the server returns. */
export async function downloadXlsxFromCsv(
  http: HttpClient,
  csv: string,
  options: XlsxExportInfo & { readonly fileName: string },
): Promise<void> {
  const body = { title: options.title, fileName: options.fileName, meta: options.meta.slice(0, 20), csv };
  await downloadPosted(http, '/api/exports/xlsx', body, `${options.fileName}.xlsx`);
}
