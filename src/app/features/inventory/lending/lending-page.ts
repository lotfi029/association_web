import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { lendingAddress } from './lending-address';
import { LendingWindow } from './lending-window';

/** One loan as a page, `/inventory/lending/<id>`: its window's content and steps, rendered inline. */
@Component({
  selector: 'app-lending-page',
  imports: [AmsDrawerPage, AmsPageFrame, LendingWindow],
  template: `
    <ams-page-frame>
      <div amsDrawerPage>
        <app-lending-window [lendingId]="id()" [inPage]="true" [tab]="address.tab()" [step]="address.step()" (stepOpened)="address.stepOpened()" (tabChange)="address.moveTo($event)" />
      </div>
    </ams-page-frame>
  `,
  host: { style: 'display: block' },
})
export class LendingPage {
  private readonly route = inject(ActivatedRoute);
  protected readonly address = lendingAddress();
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
}
