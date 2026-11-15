import { HttpParams } from '@angular/common/http';

/** INV3-W1: a query object as `HttpParams`, dropping null, undefined and '' (free text goes in params, never in a URL
 * template - CR-WEB). Arrays repeat the key (`ids=a&ids=b`, the API's `Guid[]` binding). */
export function toParams(query: object): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === null || value === undefined || value === '') continue;
    if (Array.isArray(value)) for (const v of value) params = params.append(key, String(v));
    else params = params.set(key, String(value));
  }
  return params;
}
