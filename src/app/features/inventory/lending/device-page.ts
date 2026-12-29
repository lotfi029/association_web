import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { DeviceWindow } from './device-window';
import { lendingAddress } from './lending-address';

/** One device as a page, `/inventory/lending/devices/<id>`: its window's content and steps, rendered inline. */
@Component({
  selector: 'app-device-page',
  imports: [AmsDrawerPage, AmsPageFrame, DeviceWindow],
  template: `
    <ams-page-frame>
      <div amsDrawerPage>
        <app-device-window [deviceId]="id()" [inPage]="true" [tab]="address.tab()" (tabChange)="address.moveTo($event)" />
      </div>
    </ams-page-frame>
  `,
  host: { style: 'display: block' },
})
export class DevicePage {
  private readonly route = inject(ActivatedRoute);
  protected readonly address = lendingAddress();
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
}
