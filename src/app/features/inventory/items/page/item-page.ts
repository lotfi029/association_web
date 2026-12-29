import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { ItemWindow } from '../window/item-window';

/** One item as a page, `/inventory/items/<id>` (`?section=` for one of its tabs): its window's content, rendered inline. */
@Component({
  selector: 'app-item-page',
  imports: [AmsDrawerPage, AmsPageFrame, ItemWindow],
  template: `
    <ams-page-frame>
      <div amsDrawerPage>
        <app-item-window [itemId]="id()" [inPage]="true" (otherAsked)="openOther($event)" />
      </div>
    </ams-page-frame>
  `,
  host: { style: 'display: block' },
})
export class ItemPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });

  protected openOther(id: string): void {
    void this.router.navigate(['/inventory/items', id]);
  }
}
