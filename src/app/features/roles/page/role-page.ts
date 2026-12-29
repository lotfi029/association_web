import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { RoleDetailView } from '../detail/role-detail';

/** A role's own page, `/roles/:id` (association_docs#183): where its permissions are given. A deleted role goes back to the list. The bar that
 * saves them stands under the content, in sight wherever the page was scrolled to. */
@Component({
  selector: 'app-role-page',
  imports: [AmsPageFrame, NgTemplateOutlet, RoleDetailView],
  template: `
    <ams-page-frame>
      <app-role-detail #detail [roleId]="id()" (deleted)="toList()" />
      <!-- Not the frame's own place for buttons (\`ends\`): that is the end of the title's row, where the role's buttons stand. This bar speaks of what
           was changed in the content, so it stands under the content, and this slot is the frame's one place there. -->
      <ng-container framePager [ngTemplateOutlet]="detail.saveBar() ?? null" />
    </ams-page-frame>
  `,
})
export class RolePage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly record = viewChild.required(RoleDetailView);
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
  /** Nothing changed on a role that is gone can be saved any more. */
  private gone = false;

  /** The route's `leaveGuard` asks here. */
  mayLeave(): boolean | Promise<boolean> {
    return this.gone || this.record().mayLeave();
  }

  protected toList(): void {
    this.gone = true;
    void this.router.navigateByUrl('/roles');
  }
}
