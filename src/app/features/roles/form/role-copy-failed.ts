import { Location } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import type { RoleDetail } from '../models/role.model';

/** Goes with the address of a new role's page (the browser's history state) when its copy failed. */
export interface FailedCopy {
  readonly roleId: string;
  readonly from: string;
  readonly reason: string;
}

/** On a new role's page: it did not get the permissions of the role it copies, and why (association_docs#186). Gone once it
 * has some. */
@Component({
  selector: 'app-role-copy-failed',
  template: `
    @if (failed(); as f) {
      <p role="alert" data-testid="role-copy-failed">لم تُنسخ صلاحيات «{{ f.from }}»، فالدور الآن بلا صلاحيات. {{ f.reason }}</p>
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
  private readonly state = (inject(Location).getState() as { failedCopy?: FailedCopy } | null)?.failedCopy;
  protected readonly failed = computed(() => (this.state?.roleId === this.role().id && this.role().permissions.length === 0 ? this.state : null));
}
