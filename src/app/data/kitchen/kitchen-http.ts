/** KW0: query-string helper for the Kitchen V2 clients - drops null / undefined / '' and stringifies the rest. */
export function query(params: Readonly<Record<string, string | number | boolean | null | undefined>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === '') continue;
    out[k] = String(v);
  }
  return out;
}

/** The header of a step that the API does once for each number: `key` comes from the window's `RequestKey`. */
export const once = (key: string) => ({ headers: { 'Idempotency-Key': key } });

export interface Created {
  readonly id: string;
}
