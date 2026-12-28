import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { topFunds } from '@util/fund-tree';

/** The wire fields the header needs from `FundSummary` (`Finance.Contracts/Funds/FundContracts.cs`). Declared here, not
 * imported from `data/finance`, because `data/reference` may not reach another `data` module (and the shell — `layout` —
 * may only reach `data/reference`). */
export interface FundScopeItem {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly kind: string;
  readonly isActive: boolean;
  /** A sponsorship program's pocket is inside this fund. */
  readonly parentFundId: string | null;
  /** Its own money, as it was when the list was read. */
  readonly balance: number;
}

/** Same per-employee convention as `ScopeStore` (`<prefix><employeeId>`, `'all'` = «كل الصناديق»). */
const FUND_KEY_PREFIX = 'ams.scope.fund.';
const ALL_SENTINEL = 'all';

/**
 * W8 (prototype v3.5 `fundScopeBox`): the header fund selector's store. The funds are the caller's in-scope, active funds
 * from `GET /api/finance/funds` (`Finance.Funds.View`; never attempted without it — no 403). «كل الصناديق» (`null`) is
 * offered only with `Finance.Funds.AllFunds`; without it the pick is always one fund (the stored one if still in scope,
 * else the first). The pick is stored per employee in `localStorage`, exactly like `ScopeStore`'s warehouse/kitchen.
 *
 * Fund-scoped list screens pass `fundIdParam()` as `fundId`. `ReferenceStore.invalidateAll()` (sign-out, login,
 * change-password re-login) calls `reset()`; a funds screen write calls `reload()`.
 */
@Injectable({ providedIn: 'root' })
export class FundScopeStore {
  private readonly http = inject(HttpClient);
  private readonly permissions = inject(PermissionService);

  private readonly _funds = signal<readonly FundScopeItem[] | null>(null);
  private readonly _selectedFundId = signal<string | null>(null);
  private readonly _error = signal(false);
  private inFlight: Promise<void> | null = null;

  /** The caller may read the funds (the selector only renders then). */
  readonly canRead = computed(() => this.permissions.has(FinancePermissions.Funds.View));
  /** «كل الصناديق» is offered. */
  readonly hasAll = computed(() => this.permissions.has(FinancePermissions.Funds.AllFunds));
  /** What the selector and every filter list: a program's pocket stays inside its fund. */
  readonly funds = computed(() => topFunds(this.all()));
  /** The pockets too, for whoever picks the fund of a document. */
  readonly all = computed(() => this._funds() ?? []);
  readonly loaded = computed(() => this._funds() !== null);
  readonly error = this._error.asReadonly();
  /** `null` = «كل الصناديق» (or nothing picked yet). */
  readonly selectedFundId = this._selectedFundId.asReadonly();
  /** True once a fund-scoped list may issue its request: the scope loaded (or failed, or the caller can't read funds —
   * the API scopes the list by itself then). Avoids a first unfiltered call right before the stored pick lands. */
  readonly ready = computed(() => !this.canRead() || this.loaded() || this._error());
  /** The `fundId` a fund-scoped list passes (`null` = none, i.e. every fund in the caller's scope). */
  readonly fundIdParam = computed(() => (this.ready() ? this._selectedFundId() : null));
  readonly selectedFund = computed(() => this.funds().find((f) => f.id === this._selectedFundId()) ?? null);

  /** The person's funds are known, and none is of this kind: a read of that fund would be refused. */
  lacks(kind: string): boolean {
    return this.canRead() && this.loaded() && !this.hasAll() && !this.all().some((f) => f.kind === kind);
  }

  /** Idempotent, safe from a `computed`/`effect`; a failed load stays unloaded so the next call retries. */
  ensureLoaded(): void {
    if (this._funds() !== null || this.inFlight || !this.canRead()) return;
    this._error.set(false);
    this.inFlight = this.read()
      .then((funds) => {
        this._funds.set(funds);
        this._selectedFundId.set(this.readStoredSelection(topFunds(funds)));
      })
      .catch(() => this._error.set(true))
      .finally(() => {
        this.inFlight = null;
      });
  }

  /** For a form that picks a fund: the list on hand stays while it is read again, because a new program's pocket is made without this
   * screen knowing. A failed read keeps the old list. */
  refresh(): void {
    if (this._funds() === null) return this.ensureLoaded();
    const before = this._funds();
    void this.read()
      .then((funds) => {
        if (this._funds() === before) this._funds.set(funds);
      })
      .catch(() => undefined);
  }

  private async read(): Promise<readonly FundScopeItem[]> {
    const rows = await firstValueFrom(this.http.get<readonly FundScopeItem[]>('/api/finance/funds'));
    return rows.map((r) => ({ id: r.id, code: r.code, nameAr: r.nameAr, kind: r.kind, isActive: r.isActive, parentFundId: r.parentFundId ?? null, balance: r.balance ?? 0 }));
  }

  /** `null` = «كل الصناديق» — ignored without `Funds.AllFunds` (the header only offers it then). */
  select(id: string | null): void {
    if (id === null && !this.hasAll()) return;
    this._selectedFundId.set(id);
    const employeeId = this.permissions.employeeId();
    if (!employeeId) return;
    try {
      localStorage.setItem(FUND_KEY_PREFIX + employeeId, id ?? ALL_SENTINEL);
    } catch {
      // The pick just won't survive a reload. Not fatal.
    }
  }

  /** After a fund create / edit / status change: re-read the list, keeping the stored pick when it is still valid. */
  reload(): void {
    this._funds.set(null);
    this.inFlight = null;
    this.ensureLoaded();
  }

  /** Sign-out / login: forget the list, the pick and the error (the next employee's pick is read from their own key). */
  reset(): void {
    this._funds.set(null);
    this._selectedFundId.set(null);
    this._error.set(false);
    this.inFlight = null;
  }

  private readStoredSelection(funds: readonly FundScopeItem[]): string | null {
    const hasAll = this.hasAll();
    const employeeId = this.permissions.employeeId();
    try {
      const stored = employeeId ? localStorage.getItem(FUND_KEY_PREFIX + employeeId) : null;
      if (stored === ALL_SENTINEL && hasAll) return null;
      if (stored && funds.some((f) => f.id === stored)) return stored;
    } catch {
      // Storage disabled — fall through to the default.
    }
    if (hasAll) return null;
    return funds[0]?.id ?? null;
  }
}
