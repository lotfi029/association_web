import { Component, effect, inject, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { number } from '@core/format/format';
import { AmsDate } from '@ui/date/date';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { lineAddress } from './line-address';
import { LineBody } from './window/line-body';
import { LineMain } from './window/line-main';
import { LineMore } from './window/line-more';
import { LineOnTop } from './window/line-on-top';
import { LineStore } from './window/line-store';

/** A production line as a page (`/kitchen/lines/<id>?at=<tab>`): its window's own body (`line-window.ts`) under a page's top. */
@Component({
  selector: 'app-kitchen-production-line-page',
  imports: [AmsDate, AmsPageFrame, AmsPill, AmsRecordTop, LineBody, LineMain, LineMore, LineOnTop],
  providers: [LineStore],
  template: `
    <ams-page-frame>
      <ams-record-top frameTitle [heading]="store.line() ? store.name() : ''" backLabel="بنود الإنتاج" backLink="/kitchen/production" [backQuery]="{ tab: 'lines' }" data-testid="line-page">
        @if (store.line(); as l) {
          <ams-pill recordStatus [variant]="store.pill().variant">{{ store.pill().label }}</ams-pill>
        }
        @if (store.line(); as l) {
          <span recordMeta><span dir="ltr">{{ l.number }}</span> · {{ number(l.plannedServings) }} حصة · <ams-date [value]="l.plannedDate" />@if (store.card()?.frozen) { · مجمّد }</span>
        }
        @if (store.main()) {
          <app-kitchen-line-main recordMain />
        }
        @if (store.menu().length) {
          <app-kitchen-line-more recordActions [onTop]="top" />
        }
      </ams-record-top>
      <app-kitchen-line-body />
    </ams-page-frame>
    <app-kitchen-line-on-top #top (deleted)="leave()" />
  `,
  styleUrl: './kitchen-page.scss',
})
export class ProductionLinePage {
  protected readonly store = inject(LineStore);
  private readonly router = inject(Router);
  private readonly address = lineAddress();
  private readonly id = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('id'))), { initialValue: null });
  protected readonly number = number;

  constructor() {
    this.store.tabMoved = (tab) => this.address.moveTo(tab);
    effect(() => {
      const [id, run] = [this.id(), this.address.run()];
      untracked(() => this.store.show(id, run, null));
    });
    effect(() => this.store.asked.set(this.address.tab()));
  }

  protected leave(): void {
    void this.router.navigate(['/kitchen/production'], { queryParams: { tab: 'lines' } });
  }
}
