import { Component, computed, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { number } from '@core/format/format';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { handOutQuery } from '../../meals-out/meal-batch';
import { LineStore } from './line-store';

/** What a produced line made: its batches, and «صرف» of the one that expires first. */
@Component({
  selector: 'app-kitchen-line-made',
  imports: [AmsButton, AmsDate, NgTemplateOutlet, RouterLink],
  template: `
    @for (b of store.batches(); track b.id) {
      @if (store.canOpenBatches()) {
        <a class="batch" routerLink="/kitchen/meals" [queryParams]="{ tab: 'batches', open: b.id }" data-testid="line-batch">
          <ng-container [ngTemplateOutlet]="batch" [ngTemplateOutletContext]="{ $implicit: b }" />
        </a>
      } @else {
        <div class="batch" data-testid="line-batch">
          <ng-container [ngTemplateOutlet]="batch" [ngTemplateOutletContext]="{ $implicit: b }" />
        </div>
      }
    }
    <ng-template #batch let-b>
      <strong>الوجبات الجاهزة <bdi dir="ltr">{{ b.number }}</bdi></strong>
      <span>بقي {{ number(b.remaining) }} من {{ number(b.produced) }} · تنتهي <ams-date [value]="b.useByUtc" time /></span>
    </ng-template>
    @if (handOutHere() && canHandOut()) {
      <ams-button data-testid="line-hand-out" (click)="handOut()">صرف</ams-button>
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s3); justify-items: start; }
    :host:empty { display: none; }
    .batch { display: grid; gap: var(--s1); width: 100%; box-sizing: border-box; padding: var(--s3) var(--s4); border: 1px solid var(--border); border-radius: var(--r-input); color: var(--text); text-decoration: none; }
    a.batch:hover { border-color: var(--accent); }
    .batch > span { color: var(--text-2); }
  `,
})
export class LineMade {
  protected readonly store = inject(LineStore);
  private readonly router = inject(Router);
  protected readonly number = number;

  /** «صرف» here, while the main button is another step's. */
  readonly handOutHere = input(false);
  private readonly next = computed(() => this.store.batches().filter((b) => b.remaining > 0).sort((a, b) => a.useByUtc.localeCompare(b.useByUtc))[0] ?? null);
  protected readonly canHandOut = computed(() => !!this.next() && this.store.canHandOut());

  handOut(): void {
    const [batch, line] = [this.next(), this.store.line()];
    if (batch && line) void this.router.navigate(['/kitchen/meals'], { queryParams: handOutQuery({ id: batch.id, mealId: line.mealId }) });
  }
}
