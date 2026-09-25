import { Injectable, signal } from '@angular/core';

/**
 * M8. A plain signal-backed store, real counts pushed in by whichever list page already loaded the
 * matching data — not a data-fetching service of its own. `core` may only depend on `core`/`util`
 * (the boundaries rule this repo enforces throughout — `core -> feature`/`core -> data` are both
 * disallowed), so this file cannot inject `ReceiptsApiService`/`LeaveApiService`/etc. itself to
 * compute a badge count independently.
 *
 * Instead, each feature list page that already fetches the exact rows a badge counts (Draft
 * receipts, pending leave requests, …) calls `setCount(key, value)` from an `effect()` once its own
 * `items()` resolves — reporting a count it already has, not fetching a new one. `shell.ts`'s own
 * `navSections` computed already reads `count(key)` reactively, so a badge appears/updates the
 * moment the user visits (or has visited, this session) the matching list screen. A badge for a
 * screen never visited this session stays unset (`null` → no badge shown), which is a real,
 * documented limitation — not a live, always-on count — recorded under Blocked in PROGRESS.md.
 */
@Injectable({ providedIn: 'root' })
export class NavBadgeService {
  private readonly counts = signal<Readonly<Record<string, number>>>({});

  /** Called by a list page's own `effect()` once it knows its own count — never by `core` itself. */
  setCount(key: string, value: number): void {
    if (this.counts()[key] === value) return;
    this.counts.update((c) => ({ ...c, [key]: value }));
  }

  /** `key` matches a `NavItemConfig.badgeKey`. `null` means "not counted yet this session" (no
   * matching list page has loaded), not "counted, and it's zero". */
  count(key: string): number | null {
    return this.counts()[key] ?? null;
  }
}
