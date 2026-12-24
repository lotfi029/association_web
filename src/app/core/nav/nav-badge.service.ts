import { Injectable, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { NAV_BADGE_SOURCES, NavBadgeSource } from './nav-badge-source';

/** At most one automatic refresh per badge per 30s — a `NavigationEnd` on every route change would
 * otherwise re-fire every visible badge's own HTTP call on every single navigation. */
const REFRESH_DEBOUNCE_MS = 30_000;

/**
 * M9 F12 (replaces M8's push model). Pulls each badge's own count from the `NavBadgeSource[]`
 * `app.config.ts` registers (`NAV_BADGE_SOURCES`) — refreshed on every `NavigationEnd` (debounced
 * per key) and via an explicit `invalidate(key)` a write action calls right after it changes the
 * count a badge tracks. A source whose `permission` the caller doesn't hold is never called at all
 * (never even attempted, let alone 403ing) — `shell.ts`'s own `navSections` computed reads
 * `count(key)` reactively, same as the M8 version.
 */
@Injectable({ providedIn: 'root' })
export class NavBadgeService {
  private readonly sources = inject(NAV_BADGE_SOURCES, { optional: true }) ?? [];
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly counts = signal<Readonly<Record<string, number>>>({});
  private readonly failures = signal<ReadonlySet<string>>(new Set());
  private readonly lastRefreshedAt = new Map<string, number>();

  constructor() {
    this.refreshVisible();
    this.router.events.pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd)).subscribe(() => this.refreshVisible());
  }

  /** `key` matches a `NavItemConfig.badgeKey`. `null` means "not loaded yet" (the source's own
   * request hasn't resolved this session), not "loaded, and it's zero". */
  count(key: string): number | null {
    // W1 (M9.5 G2): a badge whose source the caller can't read is null — never a count left over from the previous
    // user of this tab, even for the instant before `reset()` runs.
    const source = this.sources.find((s) => s.key === key);
    if (source && !this.canRead(source)) return null;
    return this.counts()[key] ?? null;
  }

  /** The caller may read this count and it is not in: still loading, or its read failed. */
  pending(key: string): boolean {
    const source = this.sources.find((s) => s.key === key);
    return !!source && this.canRead(source) && this.counts()[key] === undefined;
  }

  /** The caller may read this count, its last read failed and there is no earlier one to show. */
  failed(key: string): boolean {
    return this.pending(key) && this.failures().has(key);
  }

  /** W1 (M9.5 G2): forgets every count and refresh time — called with `ScopeStore.reset()` /
   * `ReferenceStore.invalidateAll()` on sign-out, login and the change-password re-login, then reloads what the new
   * user may see. */
  reset(): void {
    this.counts.set({});
    this.failures.set(new Set());
    this.lastRefreshedAt.clear();
    this.refreshVisible();
  }

  /** W1 (M9.5 G2): `invalidate` for several keys (the write interceptor's list). */
  invalidateMany(keys: readonly string[]): void {
    for (const key of keys) this.invalidate(key);
  }

  /** Called by a write action right after it changes the count a badge tracks (e.g. confirming a
   * kitchen issue, for the Cook's own `pendDel`) — bypasses the 30s debounce so the badge updates
   * on the affected caller's next navigation instead of waiting out the window. */
  invalidate(key: string): void {
    this.lastRefreshedAt.delete(key);
    const source = this.sources.find((s) => s.key === key);
    if (source && this.canRead(source)) this.load(source);
  }

  private refreshVisible(): void {
    const now = Date.now();
    for (const source of this.sources) {
      if (!this.canRead(source)) continue;
      const last = this.lastRefreshedAt.get(source.key);
      if (last !== undefined && now - last < REFRESH_DEBOUNCE_MS) continue;
      this.load(source);
    }
  }

  private canRead(source: NavBadgeSource): boolean {
    return typeof source.permission === 'string' ? this.permissions.has(source.permission) : this.permissions.hasAny(source.permission);
  }

  private load(source: NavBadgeSource): void {
    this.lastRefreshedAt.set(source.key, Date.now());
    this.markFailed(source.key, false);
    source.load().subscribe({
      next: (value) => this.counts.update((c) => ({ ...c, [source.key]: value })),
      // A single badge's own fetch failing (403, network) must not disturb any other badge or
      // throw inside the router's own NavigationEnd subscription — it just stays at its last known
      // value (or unset, on a first-ever failure: `failed`).
      error: () => this.markFailed(source.key, true),
    });
  }

  private markFailed(key: string, failed: boolean): void {
    if (this.failures().has(key) === failed) return;
    this.failures.update((keys) => new Set(failed ? [...keys, key] : [...keys].filter((k) => k !== key)));
  }
}
