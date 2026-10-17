import { HttpErrorResponse } from '@angular/common/http';

/**
 * BS-W7 (C-2): a request read as a `blob` (attachment content, downloads) gets its error body as a Blob too, so the
 * API's ProblemDetails is unreadable by `ErrorDisplayService` until it is parsed. Returns the same error with a JSON Blob
 * body parsed into an object; anything else (not an HTTP error, a non-JSON or unreadable body) comes back unchanged.
 */
export async function withParsedBlobError(error: unknown): Promise<unknown> {
  if (!(error instanceof HttpErrorResponse) || !(error.error instanceof Blob)) return error;
  const body = error.error;
  if (!/json/i.test(body.type)) return error;
  try {
    const parsed: unknown = JSON.parse(await body.text());
    return new HttpErrorResponse({
      error: parsed,
      headers: error.headers,
      status: error.status,
      statusText: error.statusText,
      url: error.url ?? undefined,
    });
  } catch {
    return error;
  }
}
