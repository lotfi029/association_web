import { Injectable } from '@angular/core';
import ar from './ar.json';

type ErrorParams = Record<string, string | number>;

/**
 * One ar.json plus a signal-backed accessor — not @angular/localize, which is build-time,
 * one-bundle-per-locale tooling this single-locale app doesn't need (G3's rule). `t()` looks up
 * a dotted path for ordinary UI strings; `error()` looks up an error code and fills in any
 * `{placeholder}` from client-side context — used for exactly the three Leave.* codes the API
 * itself declines to translate because it has nowhere to put the numbers (R2).
 */
@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly dict: Record<string, unknown> = ar;

  t(path: string, params?: ErrorParams): string {
    const value = path
      .split('.')
      .reduce<unknown>((obj, key) => (obj as Record<string, unknown> | undefined)?.[key], this.dict);
    if (typeof value !== 'string') return path;
    if (!params) return value;
    return Object.entries(params).reduce(
      (msg, [key, val]) => msg.replaceAll(`{${key}}`, String(val)),
      value,
    );
  }

  /** Returns the Arabic message for an API error `title` (code), or null if this map has no
   * entry — callers fall back to `detail` and should `console.warn` the code (decision 2). */
  error(code: string, params?: ErrorParams): string | null {
    const errors = this.dict['errors'] as Record<string, unknown> | undefined;
    const template = errors?.[code];
    if (typeof template !== 'string') return null;
    if (!params) return template;
    return Object.entries(params).reduce(
      (msg, [key, value]) => msg.replaceAll(`{${key}}`, String(value)),
      template,
    );
  }
}
