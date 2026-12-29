import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { SpnSponsorshipForm } from './spn-sponsorship-form';
import { SpnSponsorshipWindow } from './spn-sponsorship-window';

/**
 * BRD: one sponsorship as a page, `/sponsorships/<id>`, guarded like the sponsorships list
 * (`Beneficiaries.Sponsorships.View`). It is the sponsorship window rendered inline (`inPage`): the same data, tables and
 * actions, laid out as cards under the record's top; «تعديل» opens the form here. An unknown sponsorship reads
 * «الكفالة غير موجودة.» (the server's 404).
 */
@Component({
  selector: 'app-spn-sponsorship-page',
  imports: [AmsPageFrame, SpnSponsorshipForm, SpnSponsorshipWindow],
  template: `
    <ams-page-frame>
      <app-spn-sponsorship-window #win [sponsorshipId]="id()" [inPage]="true" (edit)="edit($event)" />
    </ams-page-frame>
    <app-spn-sponsorship-form [(open)]="formOpen" [sponsorshipId]="formId()" (saved)="win.load()" />
  `,
})
export class SpnSponsorshipPage {
  private readonly route = inject(ActivatedRoute);
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
  protected readonly formOpen = signal(false);
  protected readonly formId = signal<string | null>(null);

  protected edit(id: string): void {
    this.formId.set(id);
    this.formOpen.set(true);
  }
}
