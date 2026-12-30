import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { AmsTabs } from '@ui/tabs/tabs';
import { CostTab } from './cost-tab';
import { LineStore } from './line-store';
import { LogTab } from './log-tab';
import { MaterialsTab } from './materials-tab';
import { NowTab } from './now-tab';

/** The four tabs of a line: the same in its window and on its page. Every pane stays in place, so the card prints whole. On
 * the page (`ams-page-frame`) the open pane scrolls under the tabs. */
@Component({
  selector: 'app-kitchen-line-body',
  imports: [AmsLoadError, AmsLoading, AmsPrintPage, AmsTabs, CostTab, LogTab, MaterialsTab, NowTab],
  template: `
    @if (store.loadError(); as message) {
      <!-- «الآن» is not on screen to say it. -->
      @if (store.failure(); as sentence) {
        <p class="error" role="alert">{{ sentence }}</p>
      }
      @for (s of store.allSentences(); track s.key) {
        <p class="error" role="alert">{{ s.sentence }}</p>
      }
      <ams-load-error [message]="message" (retried)="store.reload()" />
    } @else if (!store.card()) {
      <ams-loading />
    } @else {
      <ams-tabs label="أقسام البند" idPrefix="line-" [tabs]="store.tabs()" [active]="store.tab()" [panels]="true" (activeChange)="goTo($event)" />
      <ams-print-page #panes class="ams-frame-scroll ams-frame-scroll--open" title="بطاقة بند الإنتاج" [subtitle]="store.name() + ' · ' + store.line()!.number" [signatures]="['مدير المطبخ', 'أمين المخزن']">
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
    /* In the window the tabs stay at its top, and the column titles stop under them. */
    :host-context(.ams-drawer__body) ams-tabs { position: sticky; top: var(--stick, 0px); z-index: 3; background: var(--surface); }
    :host-context(.ams-drawer__body) ams-print-page { --stick: calc(var(--ctl-h-touch) - var(--page-end, 0px)); }
  `,
})
export class LineBody {
  protected readonly store = inject(LineStore);
  private readonly panes = viewChild('panes', { read: ElementRef<HTMLElement> });

  /** Another tab opens at its start, not as far down as the last one was read. */
  protected goTo(tab: string): void {
    this.store.goTo(tab);
    const panes = this.panes()?.nativeElement;
    if (panes) panes.scrollTop = 0;
  }
}
