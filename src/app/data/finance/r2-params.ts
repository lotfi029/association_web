import { HttpParams } from '@angular/common/http';

/** R2W1: a query string from a filter object — `null`, `undefined` and `''` are left out; strings are trimmed. */
export function queryParams(filters: object): HttpParams {
  let params = new HttpParams();
  for (const [key, raw] of Object.entries(filters) as [string, unknown][]) {
    if (raw === null || raw === undefined) continue;
    const value = typeof raw === 'string' ? raw.trim() : String(raw);
    if (value !== '') params = params.set(key, value);
  }
  return params;
}
