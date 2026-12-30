import { Location } from '@angular/common';
import { Component, computed, effect, inject, input, linkedSignal } from '@angular/core';
import type { RoleDetail } from '../models/role.model';

/** Goes with the address of a new role's page (the browser's history state) when its copy failed. */
export interface FailedCopy {
  readonly roleId: string;
  readonly from: string;
  readonly reason: string;
  /** Someone else changed the new role first (`Role.Stale`), so it may have permissions: theirs. */
  readonly stale: boolean;
}

/** On a new role's page: it did not get the permissions of the role it copies, and why (association_docs#186). Gone once it
 * has some; when they are someone else's, once the role is changed after that (association_docs#275). */
@Component({
  selector: 'app-role-copy-failed',
  template: `
    @if (failed(); as f) {
      <p role="alert" data-testid="role-copy-failed">لم تُنسخ صلاحيات «{{ f.from }}»{{ role().permissions.length ? '.' : '، فالدور الآن بلا صلاحيات.' }} {{ f.reason }}</p>
    }
  `,
  styles: `
    p {
      margin: 0;
      padding: var(--s3) var(--s4);
      border: 1px solid var(--warning-bd);
      border-radius: var(--r-input);
      background: var(--warning-bg);
      color: var(--warning);
    }
  `,
})
export class RoleCopyFailed {
  readonly role = input.required<RoleDetail>();
  private readonly location = inject(Location);
  private readonly state = (this.location.getState() as { failedCopy?: FailedCopy } | null)?.failedCopy;
  /** The version the page opened on. */
  private readonly first = linkedSignal<string, string>({ source: () => this.role().version, computation: (version, last) => last?.value ?? version });
  private readonly changed = computed(() => this.first() !== this.role().version);
  protected readonly failed = computed(() => {
    const [role, changed] = [this.role(), this.changed()];
    return this.state?.roleId === role.id && (role.permissions.length === 0 || (this.state.stale && !changed)) ? this.state : null;
  });

  constructor() {
    // Dropped from the history too: the page loaded again would open on the changed role and say it once more.
    effect(() => {
      if (!this.state?.stale || this.state.roleId !== this.role().id || !this.changed()) return;
      this.location.replaceState(this.location.path(true), '', { ...(this.location.getState() as object), failedCopy: undefined });
    });
  }
}
