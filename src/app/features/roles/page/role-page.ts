import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { RoleDetailView } from '../detail/role-detail';

/** A role's own page, `/roles/:id` (association_docs#183): where its permissions are given. A deleted role goes back to the list. */
@Component({
  selector: 'app-role-page',
  imports: [RoleDetailView],
  template: `<app-role-detail [roleId]="id()" (deleted)="toList()" />`,
})
export class RolePage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });

  protected toList(): void {
    void this.router.navigateByUrl('/roles');
  }
}
