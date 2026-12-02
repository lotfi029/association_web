import { Component, computed, inject, input } from '@angular/core';
import { money } from '@core/format/format';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { RequestTimelineEvent } from '@data/kitchen/models/kv2.model';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { safeRxResource } from '@util/safe-resource';

/**
 * KD-6: «السجل» of a production request - everything that happened to it, oldest first: the request, its lines' status
 * changes, the material requests, the receipts, the purchase order's approvals, the runs, the Kitchen fund expenses and the
 * cost sheet freeze. The titles are the server's Arabic; amounts are null without `Kitchen.Costing.View`.
 */
@Component({
  selector: 'app-kitchen-request-timeline-tab',
  imports: [AmsCard, AmsDate],
  template: `
    @if (res.error()) {
      <p class="note note--danger" role="status">تعذّر تحميل السجل. <button type="button" class="linklike" (click)="res.reload()">إعادة المحاولة</button></p>
    } @else if (events(); as list) {
      <ams-card heading="السجل">
        <ol class="tl" data-testid="request-timeline">
          @for (e of list; track $index) {
            <li [attr.data-kind]="e.kind">
              <span class="dot" aria-hidden="true"></span>
              <div class="body">
                <strong>{{ e.titleAr }}</strong>
                @if (e.number) {
                  <span dir="ltr" class="num">{{ e.number }}</span>
                }
                @if (e.lineNumber) {
                  <span class="muted">البند @if (e.lineNameAr) {{{ e.lineNameAr }} }<span dir="ltr">{{ e.lineNumber }}</span></span>
                }
                @if (e.amount !== null) {
                  <span class="amt">{{ money(e.amount) }}</span>
                }
                @if (e.note) {
                  <p class="muted">{{ e.note }}</p>
                }
              </div>
              <ams-date class="at" [value]="e.atUtc" [time]="true" />
            </li>
          } @empty {
            <li class="muted">لا أحداث بعد.</li>
          }
        </ol>
      </ams-card>
    } @else {
      <div class="loading">جارٍ التحميل…</div>
    }
  `,
  styleUrl: '../../lines/kitchen-page.scss',
  styles: `
    .tl { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
    .tl li { display: grid; grid-template-columns: auto 1fr auto; gap: var(--s3); align-items: start; padding: var(--s2) 0; border-bottom: 1px solid var(--border); }
    .tl li:last-child { border-bottom: 0; }
    .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); margin-top: 6px; }
    .body { display: flex; flex-wrap: wrap; gap: var(--s2); align-items: baseline; }
    .body p { flex-basis: 100%; margin: 0; }
    .at { color: var(--text-2); font-size: var(--fs-sm); white-space: nowrap; }
    .amt { font-weight: 600; }
    @media (max-width: 760px) { .tl li { grid-template-columns: auto 1fr; } .at { grid-column: 2; } }
  `,
})
export class RequestTimelineTab {
  private readonly api = inject(KitchenProductionApiService);
  protected readonly money = money;

  readonly requestId = input.required<string>();
  readonly version = input(0);

  protected readonly res = safeRxResource({
    params: () => ({ id: this.requestId(), v: this.version() }),
    stream: ({ params }) => this.api.requestTimeline(params.id),
  });
  protected readonly events = computed<readonly RequestTimelineEvent[] | null>(() => (this.res.hasValue() ? (this.res.value()?.events ?? []) : null));
}
