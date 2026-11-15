import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

export interface FlowStage {
  readonly label: string;
  /** null = not known to this caller (shown «—», never 0). */
  readonly count: number | null;
  readonly path?: string | null;
  readonly query?: Record<string, string> | null;
}

/** J (K1, W2 `ams-flow-strip`): the kitchen's production flow as chevron stages with counts; a stage with a path is a link. */
@Component({
  selector: 'ams-flow-strip',
  imports: [RouterLink],
  template: `
    <ol class="ams-flow" data-testid="flow-strip">
      @for (s of stages(); track s.label) {
        <li class="ams-flow__st">
          @if (s.path) {
            <a class="ams-flow__in" [routerLink]="s.path" [queryParams]="s.query ?? null">
              <b class="num">{{ s.count ?? '—' }}</b><span>{{ s.label }}</span>
            </a>
          } @else {
            <span class="ams-flow__in"><b class="num">{{ s.count ?? '—' }}</b><span>{{ s.label }}</span></span>
          }
        </li>
      }
    </ol>
  `,
  styles: `
    .ams-flow { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
    .ams-flow__st { flex: 1 1 120px; min-width: 0; }
    .ams-flow__in { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 56px; padding: 6px 10px;
      background: var(--accent-bg); border: 1px solid var(--accent-bd); border-radius: 8px; color: var(--accent-fg); text-decoration: none;
      clip-path: polygon(0 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 0 100%, 10px 50%); }
    a.ams-flow__in:hover { background: var(--surface); }
    a.ams-flow__in:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .ams-flow__in b { font-family: var(--font-num); font-size: 18px; color: var(--heading); }
    .ams-flow__in span { font-size: 12px; font-weight: 700; text-align: center; }
    @media (max-width: 760px) { .ams-flow__in { clip-path: none; } }
  `,
})
export class AmsFlowStrip {
  readonly stages = input.required<readonly FlowStage[]>();
}
