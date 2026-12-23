import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { SpnSponsorshipForm } from './spn-sponsorship-form';
import { SpnSponsorshipWindow } from './spn-sponsorship-window';

/**
 * BRD: one sponsorship as a page, `/sponsorships/<id>`, guarded like the sponsorships list
 * (`Beneficiaries.Sponsorships.View`). It is the sponsorship window rendered inline (`inPage`): the same data, tables and
 * actions, laid out as cards under the page's own header; «تعديل» opens the form here. An unknown sponsorship reads
 * «الكفالة غير موجودة.» (the server's 404).
 */
@Component({
  selector: 'app-spn-sponsorship-page',
  imports: [RouterLink, SpnSponsorshipForm, SpnSponsorshipWindow],
  template: `
    <nav class="crumbs" aria-label="مسار الصفحة">
      <a routerLink="/sponsorships" [queryParams]="{ tab: 'sponsorships' }" data-testid="spn-page-back">كل الكفالات</a>
    </nav>
    <app-spn-sponsorship-window #win [sponsorshipId]="id()" [inPage]="true" (edit)="edit($event)" />
    <app-spn-sponsorship-form [(open)]="formOpen" [sponsorshipId]="formId()" (saved)="win.load()" />
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--s3);
      min-width: 0;
    }
    .crumbs {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s2);
      font-size: var(--fs-sm);
      color: var(--text-3);
    }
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
