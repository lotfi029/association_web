import { Injectable } from '@angular/core';

/**
 * CR-WEB (WEB-5, LW-3): the root stores outside `data/reference` that hold one user's data (loan setup lists, category
 * kinds, loan readiness) register their `reset()` here when they are created; `ReferenceStore.invalidateAll()` — run on
 * sign-out, login, change-password and after a master-data write — calls `resetAll()`. A registry rather than direct
 * imports because `data/reference` may not depend on `data/finance` (the module boundary rule).
 */
@Injectable({ providedIn: 'root' })
export class SessionResets {
  private readonly resets = new Set<() => void>();

  register(reset: () => void): void {
    this.resets.add(reset);
  }

  resetAll(): void {
    for (const reset of this.resets) reset();
  }
}
