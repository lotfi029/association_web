import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { AmsDrawerPage } from '@ui/drawer/drawer';
import { HandOutWindow } from './hand-out-window';

/** One hand-out as a page, `/kitchen/meal-distributions/<id>`: its window's content and steps, rendered inline. */
@Component({
  selector: 'app-kitchen-meal-distribution-page',
  imports: [AmsDrawerPage, HandOutWindow],
  template: `
    <div amsDrawerPage>
      <app-hand-out-window [handOutId]="id()" [inPage]="true" (deleted)="back()" />
    </div>
  `,
  host: { style: 'display: block' },
})
export class MealDistributionPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });

  protected back(): void {
    void this.router.navigate(['/kitchen/meals'], { queryParams: { tab: 'distributions' } });
  }
}
