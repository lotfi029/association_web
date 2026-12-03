import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SessionResets } from '@core/auth/session-resets';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenProductionApiService } from './kitchen-production-api.service';
import type { ProductionLineName } from './models/kv2.model';

/** The API accepts 200 ids; 150 keeps the request line under Kestrel's 8 KB (R1). */
const CHUNK = 150;

/**
 * KD-N: a production line's name for screens whose rows carry only `lineId` / `lineNumber` (runs, extras, meal batches,
 * the store, returns, write-offs). The read needs `Kitchen.Production.View` - without it (an extras approver) nothing is
 * asked and the number stays on screen (zero 403). `resolve(ids)` asks once per id through `GET /production-lines/names`; `label(id, number)`
 * is the line's own name, else its number, else «—» while unknown. A failed read leaves the number on screen.
 */
@Injectable({ providedIn: 'root' })
export class LineNamesStore {
  private readonly api = inject(KitchenProductionApiService);
  private readonly permissions = inject(PermissionService);
  private readonly names = signal<ReadonlyMap<string, ProductionLineName>>(new Map());
  private readonly asked = new Set<string>();
  private generation = 0;

  constructor() {
    inject(SessionResets).register(() => this.reset());
  }

  resolve(ids: readonly (string | null | undefined)[]): void {
    if (!this.permissions.has(KitchenPermissions.Production.View)) return;
    const missing = [...new Set(ids.filter((id): id is string => !!id && !this.asked.has(id)))];
    if (missing.length === 0) return;
    for (const id of missing) this.asked.add(id);
    const generation = this.generation;
    for (let i = 0; i < missing.length; i += CHUNK) {
      const chunk = missing.slice(i, i + CHUNK);
      firstValueFrom(this.api.lineNames(chunk)).then(
        (rows) => {
          if (generation !== this.generation) return;
          this.names.update((map) => {
            const next = new Map(map);
            for (const r of rows) next.set(r.id, r);
            return next;
          });
        },
        () => {
          for (const id of chunk) this.asked.delete(id);
        },
      );
    }
  }

  /** The line's own name, else its number. */
  label(id: string | null | undefined, number: string | null | undefined): string {
    const name = id ? this.names().get(id)?.nameAr : null;
    return name?.trim() || number || '—';
  }

  /** Called after a rename so the next read asks again. */
  forget(id: string): void {
    this.asked.delete(id);
    this.names.update((map) => {
      const next = new Map(map);
      next.delete(id);
      return next;
    });
  }

  private reset(): void {
    this.generation++;
    this.asked.clear();
    this.names.set(new Map());
  }
}
