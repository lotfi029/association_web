import { Component, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { MealWindow } from './meal-window';

/** One meal as a page, `/kitchen/masters/meals/<id>` (`?version=<id>` for one of its recipe versions): its window's content,
 * rendered inline. */
@Component({
  selector: 'app-kitchen-meal-page',
  imports: [AmsDrawerPage, AmsPageFrame, MealWindow],
  template: `
    <ams-page-frame>
      <div amsDrawerPage>
        <app-meal-window [mealId]="id()" [inPage]="true" (deleted)="back()" />
      </div>
    </ams-page-frame>
  `,
  host: { style: 'display: block' },
})
export class MealPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly record = viewChild.required(MealWindow);
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });

  /** The route's `leaveGuard` asks here. */
  mayLeave(): boolean | Promise<boolean> {
    return this.record().mayLeave();
  }

  protected back(): void {
    void this.router.navigate(['/kitchen/production'], { queryParams: { tab: 'meals' } });
  }
}
