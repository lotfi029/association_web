import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { drawerParam } from '@core/router/drawer-param';
import { AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { SupplierWindow } from './supplier-window';

/** One supplier as a page, `/suppliers/<id>` (`?section=` for one of its tabs): its window's content, rendered inline. */
@Component({
  selector: 'app-supplier-page',
  imports: [AmsDrawerPage, AmsPageFrame, SupplierWindow],
  template: `
    <ams-page-frame>
      <div amsDrawerPage>
        <app-supplier-window [supplierId]="id()" [inPage]="true" [tab]="section.id()" (tabChange)="section.open($event!)" />
      </div>
    </ams-page-frame>
  `,
  host: { style: 'display: block' },
})
export class SupplierPage {
  private readonly route = inject(ActivatedRoute);
  protected readonly section = drawerParam('section');
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
}
