import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

export interface ConnectionRow {
  readonly label: string;
  readonly count: number;
  readonly path?: string | null;
  readonly query?: Record<string, string> | null;
}

export interface ConnectionColumn {
  readonly heading: string;
  readonly rows: readonly ConnectionRow[];
}

/** J (§2 «Connections», W2): columns × rows - name | a 40 px count badge in a fixed 52 px column; shorter columns are
 * padded with blank rows so the three line up; under 900 px the columns stack and the blank rows hide. */
@Component({
  selector: 'ams-connections-grid',
  imports: [RouterLink],
  template: `
    <div class="ams-cg" data-testid="connections-grid">
      @for (col of padded(); track col.heading) {
        <div class="ams-cg__col">
          <div class="ams-cg__hd"><span>{{ col.heading }}</span><span class="ams-cg__n">العدد</span></div>
          @for (r of col.rows; track $index) {
            @if (r) {
              <div class="ams-cg__row">
                @if (r.path) {
                  <a [routerLink]="r.path" [queryParams]="r.query ?? null">{{ r.label }}</a>
                } @else {
                  <span>{{ r.label }}</span>
                }
                <span class="ams-cg__n"><span class="ams-cg__b num">{{ r.count }}</span></span>
              </div>
            } @else {
              <div class="ams-cg__row ams-cg__row--blank" aria-hidden="true"></div>
            }
          }
        </div>
      }
    </div>
  `,
  styles: `
    .ams-cg { display: grid; grid-template-columns: repeat(var(--cols, 3), minmax(0, 1fr)); }
    .ams-cg__col { min-width: 0; border-inline-start: 1px solid var(--border-card); }
    .ams-cg__col:first-child { border-inline-start: 0; }
    .ams-cg__hd, .ams-cg__row { display: grid; grid-template-columns: minmax(0, 1fr) 52px; align-items: center; min-height: var(--s6); padding-inline: var(--s3); }
    .ams-cg__hd { background: var(--th-bg); color: var(--th-fg); font-size: var(--fs-label); font-weight: 700; }
    .ams-cg__row { border-top: 1px solid var(--border-card); font-size: var(--fs-sm); }
    .ams-cg__n { text-align: center; }
    .ams-cg__b { display: inline-flex; justify-content: center; min-width: 40px; border-radius: 999px; background: var(--accent-bg); color: var(--accent-fg);
      font-family: var(--font-num); font-size: var(--fs-label); font-weight: 700; border: 1px solid var(--accent-bd); }
    @media (max-width: 900px) { .ams-cg { grid-template-columns: minmax(0, 1fr); } .ams-cg__col { border-inline-start: 0; } .ams-cg__row--blank { display: none; } }
  `,
  host: { '[style.--cols]': 'columns().length || 1' },
})
export class AmsConnectionsGrid {
  readonly columns = input.required<readonly ConnectionColumn[]>();
  protected readonly padded = computed(() => {
    const max = Math.max(0, ...this.columns().map((c) => c.rows.length));
    return this.columns().map((c) => ({
      heading: c.heading,
      rows: [...c.rows, ...Array<ConnectionRow | null>(max - c.rows.length).fill(null)] as readonly (ConnectionRow | null)[],
    }));
  });
}
