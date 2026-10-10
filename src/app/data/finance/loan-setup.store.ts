import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SessionResets } from '@core/auth/session-resets';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { LoanReadinessStore } from './loan-readiness.store';
import { LoanSetupApiService } from './loan-setup-api.service';
import type { LoanCenterItem, LoanProjectItem, LoanVillageItem } from './models/loan-setup.model';

/**
 * R2W1 (C5): the loan master lists for pickers and filters — centers, villages and projects, every status, loaded once
 * per session with `Finance.Loans.View` (the reads' gate) and reloaded after a setup write. Rows on screen never need
 * it for their names (every rev. 2 read carries its own `*NameAr`, R1); there is no `?ids=` mode on these lookups.
 */
@Injectable({ providedIn: 'root' })
export class LoanSetupStore {
  private readonly api = inject(LoanSetupApiService);
  private readonly permissions = inject(PermissionService);
  private readonly readiness = inject(LoanReadinessStore);
  private loading: Promise<void> | null = null;
  /** WEB-5: bumped by `reset()` so a load that started before a sign-out never writes into the next session. */
  private generation = 0;

  readonly centers = signal<readonly LoanCenterItem[]>([]);
  readonly villages = signal<readonly LoanVillageItem[]>([]);
  readonly projects = signal<readonly LoanProjectItem[]>([]);
  readonly loaded = signal(false);

  constructor() {
    inject(SessionResets).register(() => this.reset());
  }

  readonly activeCenters = computed(() => this.centers().filter((c) => c.isActive));
  readonly activeProjects = computed(() => this.projects().filter((p) => p.isActive));

  /** The villages of `centerId` (active only when `activeOnly`); every village when `centerId` is empty. */
  villagesOf(centerId: string | null, activeOnly = false): readonly LoanVillageItem[] {
    return this.villages().filter((v) => (!centerId || v.centerId === centerId) && (!activeOnly || v.isActive));
  }

  ensureLoaded(): Promise<void> {
    if (this.loaded() || !this.permissions.has(FinancePermissions.Loans.View)) return Promise.resolve();
    return (this.loading ??= this.load());
  }

  reload(): Promise<void> {
    // LOAN-DELIVERY C-4: a setup write can change the «ابدأ هنا» counts (centers with a village, projects).
    this.readiness.refresh();
    this.loaded.set(false);
    this.loading = null;
    return this.ensureLoaded();
  }

  /** WEB-5: called from `ReferenceStore.invalidateAll()` (sign-out, login, change-password) — the next user starts empty. */
  reset(): void {
    this.generation++;
    this.loading = null;
    this.loaded.set(false);
    this.centers.set([]);
    this.villages.set([]);
    this.projects.set([]);
  }

  private async load(): Promise<void> {
    const generation = this.generation;
    try {
      const [centers, villages, projects] = await Promise.all([
        firstValueFrom(this.api.centers(true)),
        firstValueFrom(this.api.villages(null, true)),
        firstValueFrom(this.api.projects(true)),
      ]);
      if (generation !== this.generation) return;
      this.centers.set(centers);
      this.villages.set(villages);
      this.projects.set(projects);
      this.loaded.set(true);
    } finally {
      if (generation === this.generation) this.loading = null;
    }
  }
}
