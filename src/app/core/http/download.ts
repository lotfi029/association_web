import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { inHomeScreenApp } from '@util/apple-device';
import { fileToSave } from '@util/file-to-save';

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
  const { blob, name } = await posted(http, url, body, fallbackName);
  saveBlob(blob, name);
}

/** The same for a PDF that is to be printed on an iPhone or an iPad (`util/paper.ts`). One that is not `wanted` any more when it comes is dropped. */
export async function printPosted(http: HttpClient, url: string, body: unknown, fallbackName: string, wanted: () => boolean = () => true): Promise<void> {
  const { blob, name } = await posted(http, url, body, fallbackName);
  if (wanted()) printBlob(blob, name);
}

async function posted(http: HttpClient, url: string, body: unknown, fallbackName: string): Promise<{ readonly blob: Blob; readonly name: string }> {
  const response: HttpResponse<Blob> = await firstValueFrom(http.post(url, body, { observe: 'response', responseType: 'blob' }));
  return { blob: response.body ?? new Blob([]), name: fileNameFrom(response.headers.get('Content-Disposition')) ?? fallbackName };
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

/**
 * The one way out for a file, whoever made it. Saves `blob` as `name` with an anchor click; the object URL is revoked after `keepMs`, at the
 * earliest on the next tick: some browsers start the download asynchronously, and an address revoked before that aborts it.
 * In the app on the home screen of an iPhone it waits for «حفظ الملف» instead (`util/file-to-save`).
 */
export function saveBlob(blob: Blob, name: string, keepMs = 0): void {
  if (inHomeScreenApp()) return fileToSave.set({ file: new File([blob], name, { type: blob.type }), use: 'save' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), keepMs);
}

/** Hands a PDF over for printing on an iPhone or an iPad: it waits for «طباعة», which opens the share sheet. */
function printBlob(blob: Blob, name: string): void {
  fileToSave.set({ file: new File([blob], name, { type: blob.type }), use: 'print' });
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
