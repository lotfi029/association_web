import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { LookupSection } from './lookup-section';
import { NeedTreeCard } from './need-tree-card';
import { sectionById } from './settings-sections';

/**
 * RD2 (redesign v2, A4): the body of one «إعدادات الوحدة» section (`/beneficiaries/settings/:section`). The hub page
 * (`bset`, a `layout: 'side'` + `tabFromPath` page) draws the side list and the header; this reads the section from the
 * path and shows its lookup panel, or the needs tree. These are the screens that lived under Settings → «البيانات
 * الأساسية للمستفيدين» - moved, not copied: that tab is gone from the main Settings hub, and its URLs redirect here.
 */
@Component({
  selector: 'app-beneficiary-settings-page',
  imports: [LookupSection, NeedTreeCard],
  template: `
    @for (s of [section()]; track s.id) {
      @if (s.source.kind === 'tree') {
        <app-need-tree-card />
      } @else {
        <app-lookup-section [section]="s" />
      }
    }
  `,
})
export class BeneficiarySettingsPage {
  private readonly route = inject(ActivatedRoute);
  private readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('section'))), {
    initialValue: this.route.snapshot.paramMap.get('section'),
  });
  protected readonly section = computed(() => sectionById(this.id()));
}
