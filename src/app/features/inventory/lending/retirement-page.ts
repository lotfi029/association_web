import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { RetirementWindow } from './retirement-window';

/** One retirement request as a page, `/inventory/lending/retirement/<id>`: its window's content and steps, rendered inline. */
@Component({
  selector: 'app-retirement-page',
  imports: [AmsDrawerPage, AmsPageFrame, RetirementWindow],
  template: `
    <ams-page-frame>
      <div amsDrawerPage>
        <app-retirement-window [requestId]="id()" [inPage]="true" />
      </div>
    </ams-page-frame>
  `,
  host: { style: 'display: block' },
})
export class RetirementPage {
  private readonly route = inject(ActivatedRoute);
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
}
