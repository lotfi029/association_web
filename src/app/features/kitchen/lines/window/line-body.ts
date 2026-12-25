import { Component, inject } from '@angular/core';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { AmsTabs } from '@ui/tabs/tabs';
import { CostTab } from './cost-tab';
import { LineStore } from './line-store';
import { LogTab } from './log-tab';
import { MaterialsTab } from './materials-tab';
import { NowTab } from './now-tab';

/** The four tabs of a line: the same in its window and on its page. Every pane stays in place, so the card prints whole. */
@Component({
  selector: 'app-kitchen-line-body',
  imports: [AmsLoadError, AmsLoading, AmsPrintPage, AmsTabs, CostTab, LogTab, MaterialsTab, NowTab],
  template: `
    @if (store.loadError(); as message) {
      <!-- «الآن» is not on screen to say it. -->
      @if (store.failure(); as sentence) {
        <p class="error" role="alert">{{ sentence }}</p>
      }
      <ams-load-error [message]="message" (retried)="store.reload()" />
    } @else if (!store.card()) {
      <ams-loading />
    } @else {
      <ams-tabs label="أقسام البند" idPrefix="line-" [tabs]="store.tabs()" [active]="store.tab()" [panels]="true" (activeChange)="store.goTo($event)" />
      <ams-print-page title="بطاقة بند الإنتاج" [subtitle]="store.name() + ' · ' + store.line()!.number" [signatures]="['مدير المطبخ', 'أمين المخزن']">
        @for (t of store.tabs(); track t.id) {
          <section class="tabpane" role="tabpanel" [id]="'tabpanel-line-' + t.id" [attr.aria-labelledby]="'tab-line-' + t.id" [hidden]="store.tab() !== t.id">
            @switch (t.id) {
              @case ('now') { <app-kitchen-line-now-tab /> }
              @case ('materials') { <app-kitchen-line-materials-pane /> }
              @case ('cost') { <app-kitchen-line-cost-pane /> }
              @case ('log') { <app-kitchen-line-log-pane /> }
            }
          </section>
        }
      </ams-print-page>
    }
  `,
  styleUrl: '../kitchen-page.scss',
  styles: `
    :host { min-width: 0; }
    .tabpane { min-width: 0; }
  `,
})
export class LineBody {
  protected readonly store = inject(LineStore);
}
