import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, computed, inject, signal, untracked } from '@angular/core';
import { firstValueFrom, forkJoin } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';

/** A finance entity's display name as every Finance screen reads it (W9+ registers, sponsorships, reports). */
export interface FinanceNameRef {
  readonly id: string;
  /** Account / category / fund number or code, season code; '' for a kitchen. */
  readonly code: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

/** The wire fields read here, declared locally (`data/reference` may not import `data/finance`) — verbatim from
 * `Finance.Contracts/{Accounts,Categories,Funds,Lookups}`. */
interface AccountRow {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string;
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly isActive?: boolean;
}
interface CategoryRow {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly isActive?: boolean;
}
interface FundRow {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}
interface KitchenRow {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}
interface SeasonRow {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
}

/** Ids per `?ids=` request: ≤ 150, not the API's 200 — 200 GUIDs pass Kestrel's 8 KB request line (414; see
 * `reference-store.ts` `BATCH_CHUNK_SIZE`). */
const CHUNK = 150;

/**
 * W8: account, category, fund, kitchen and season names by id for the Finance screens. Only for a caller holding
 * `Finance.Transactions.View` or `Finance.Sponsorships.View` (the finance lookups' gate) — never attempted otherwise.
 *
 * Sources (decision, contracts read verbatim): kitchens and seasons resolve through the lookups' `?ids=` (ids-mode
 * resolves inactive rows, ≤ 150 per call, chunked). The account and category lookups take **no** `ids` (they return every
 * active, in-scope row), so an inactive one would not resolve there: accounts load once from `GET /accounts` when the
 * caller holds `Accounts.View` (in-scope, inactive included), else from `GET /lookups/accounts`; categories from
 * `GET /categories?includeInactive=true` with `Categories.View`, else `GET /lookups/categories`; funds from
 * `GET /funds?includeInactive=true` with `Funds.View`, else from the fund names the account rows carry.
 * `reset()` runs from `ReferenceStore.invalidateAll()`; a write screen calls `invalidate()`.
 */
@Injectable({ providedIn: 'root' })
export class FinanceNamesStore {
  private readonly http = inject(HttpClient);
  private readonly permissions = inject(PermissionService);

  readonly canResolve = computed(
    () => this.permissions.has(FinancePermissions.Transactions.View) || this.permissions.has(FinancePermissions.Sponsorships.View),
  );

  private readonly _accounts = signal<ReadonlyMap<string, FinanceNameRef> | null>(null);
  private readonly _accountFunds = signal<ReadonlyMap<string, FinanceNameRef>>(new Map());
  private readonly _categories = signal<ReadonlyMap<string, FinanceNameRef> | null>(null);
  private readonly _funds = signal<ReadonlyMap<string, FinanceNameRef> | null>(null);
  private readonly _kitchens = signal<ReadonlyMap<string, FinanceNameRef>>(new Map());
  private readonly _seasons = signal<ReadonlyMap<string, FinanceNameRef>>(new Map());
  private readonly loads = new Map<string, Promise<void>>();
  private readonly pending = { kitchens: new Set<string>(), seasons: new Set<string>() };
  private readonly missing = { kitchens: new Set<string>(), seasons: new Set<string>() };
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** Account id → name (the whole in-scope list, loaded on first read). */
  readonly accounts = computed<ReadonlyMap<string, FinanceNameRef>>(() => {
    const map = this._accounts();
    if (!map) {
      untracked(() => void this.loadAccounts());
      return new Map();
    }
    return map;
  });

  readonly categories = computed<ReadonlyMap<string, FinanceNameRef>>(() => {
    const map = this._categories();
    if (!map) {
      untracked(() => void this.loadCategories());
      return new Map();
    }
    return map;
  });

  readonly funds = computed<ReadonlyMap<string, FinanceNameRef>>(() => {
    if (!this.permissions.has(FinancePermissions.Funds.View)) {
      this.accounts();
      return this._accountFunds();
    }
    const map = this._funds();
    if (!map) {
      untracked(() => void this.loadFunds());
      return new Map();
    }
    return map;
  });

  readonly kitchens = this._kitchens.asReadonly();
  readonly seasons = this._seasons.asReadonly();

  /** Schedules kitchen ids for `?ids=` resolution (debounced 50 ms, chunked ≤ 150). */
  resolveKitchens(ids: readonly string[]): void {
    this.request('kitchens', ids);
  }

  resolveSeasons(ids: readonly string[]): void {
    this.request('seasons', ids);
  }

  /** After a finance master-data write: the next read reloads. */
  invalidate(): void {
    this._accounts.set(null);
    this._accountFunds.set(new Map());
    this._categories.set(null);
    this._funds.set(null);
    this.loads.clear();
  }

  reset(): void {
    this.invalidate();
    this._kitchens.set(new Map());
    this._seasons.set(new Map());
    for (const set of [this.pending.kitchens, this.pending.seasons, this.missing.kitchens, this.missing.seasons]) set.clear();
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private once(key: string, load: () => Promise<void>): Promise<void> {
    const running = this.loads.get(key);
    if (running) return running;
    const promise = load().catch(() => {
      // Leave it unloaded: the next read retries.
      this.loads.delete(key);
    });
    this.loads.set(key, promise);
    return promise;
  }

  private loadAccounts(): Promise<void> {
    if (!this.canResolve()) return Promise.resolve();
    const url = this.permissions.has(FinancePermissions.Accounts.View) ? '/api/finance/accounts' : '/api/finance/lookups/accounts';
    return this.once('accounts', async () => {
      const rows = await firstValueFrom(this.http.get<readonly AccountRow[]>(url));
      this._accounts.set(new Map(rows.map((r) => [r.id, { id: r.id, code: r.number, nameAr: r.nameAr, isActive: r.isActive ?? true }])));
      this._accountFunds.set(new Map(rows.map((r) => [r.fundId, { id: r.fundId, code: '', nameAr: r.fundNameAr, isActive: true }])));
    });
  }

  private loadCategories(): Promise<void> {
    if (!this.canResolve()) return Promise.resolve();
    const full = this.permissions.has(FinancePermissions.Categories.View);
    return this.once('categories', async () => {
      const rows = await firstValueFrom(
        full
          ? this.http.get<readonly CategoryRow[]>('/api/finance/categories', { params: { includeInactive: true } })
          : this.http.get<readonly CategoryRow[]>('/api/finance/lookups/categories'),
      );
      this._categories.set(new Map(rows.map((r) => [r.id, { id: r.id, code: r.code, nameAr: r.nameAr, isActive: r.isActive ?? true }])));
    });
  }

  private loadFunds(): Promise<void> {
    if (!this.canResolve()) return Promise.resolve();
    return this.once('funds', async () => {
      const rows = await firstValueFrom(this.http.get<readonly FundRow[]>('/api/finance/funds', { params: { includeInactive: true } }));
      this._funds.set(new Map(rows.map((r) => [r.id, { id: r.id, code: r.code, nameAr: r.nameAr, isActive: r.isActive }])));
    });
  }

  private request(kind: 'kitchens' | 'seasons', ids: readonly string[]): void {
    if (!this.canResolve()) return;
    const known = untracked(kind === 'kitchens' ? this._kitchens : this._seasons);
    let changed = false;
    for (const id of ids) {
      if (!id || known.has(id) || this.pending[kind].has(id) || this.missing[kind].has(id)) continue;
      this.pending[kind].add(id);
      changed = true;
    }
    if (!changed) return;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 50);
  }

  private flush(): void {
    this.timer = null;
    this.flushKind('kitchens', '/api/finance/lookups/kitchens', (r: KitchenRow) => ({ id: r.id, code: '', nameAr: r.nameAr, isActive: r.isActive }));
    this.flushKind('seasons', '/api/finance/lookups/seasons', (r: SeasonRow) => ({ id: r.id, code: r.code, nameAr: r.nameAr, isActive: true }));
  }

  private flushKind<T extends { readonly id: string }>(kind: 'kitchens' | 'seasons', url: string, normalize: (row: T) => FinanceNameRef): void {
    const ids = [...this.pending[kind]];
    this.pending[kind].clear();
    if (ids.length === 0) return;
    const calls = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      let params = new HttpParams();
      for (const id of ids.slice(i, i + CHUNK)) params = params.append('ids', id);
      calls.push(this.http.get<readonly T[]>(url, { params }));
    }
    const target = kind === 'kitchens' ? this._kitchens : this._seasons;
    firstValueFrom(forkJoin(calls))
      .then((chunks) => {
        const next = new Map(target());
        for (const rows of chunks) for (const row of rows) next.set(row.id, normalize(row));
        for (const id of ids) if (!next.has(id)) this.missing[kind].add(id);
        target.set(next);
      })
      .catch(() => {
        // Unresolved ids stay unknown (the caller shows «—»). Not fatal.
      });
  }
}
