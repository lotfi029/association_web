/**
 * UIA-S: `localStorage` for per-viewer conveniences (the sidebar's collapsed state, pinned pages). Every access is in
 * try/catch: private mode, blocked site data or a full quota must never break a page, so a failed read gives the
 * fallback and a failed write is dropped. Never use it for state that must persist reliably.
 */
export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: the value lives for this page only.
  }
}

export function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage unavailable: there was nothing to read either.
  }
}
