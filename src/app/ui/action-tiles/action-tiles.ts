import { Component, input, output } from '@angular/core';
import { AmsIcon, IconName } from '@ui/icon/icon';

/** The tone of an action tile: money in, money out, a move between accounts, or no money at all. */
export type ActionTone = 'in' | 'out' | 'move' | 'none';

export interface ActionTile {
  readonly id: string;
  readonly icon: IconName;
  readonly title: string;
  readonly line: string;
  readonly tone: ActionTone;
}

/**
 * FRD «ماذا تريد أن تسجّل؟»: the Finance home's action tiles - an icon, a title and one line, coloured by tone. Buttons,
 * not links: the page opens the create form in place on `(picked)`. The caller passes only the tiles the user may use.
 * Four in a row on a wide screen, 2 × 2 on a phone.
 */
@Component({
  selector: 'ams-action-tiles',
  imports: [AmsIcon],
  template: `
    <div class="ams-tiles" role="group" [attr.aria-label]="label()">
      @for (t of tiles(); track t.id) {
        <button type="button" class="ams-tiles__tile" [class]="'ams-tiles__tile ams-tiles__tile--' + t.tone" [attr.data-tile]="t.id" (click)="picked.emit(t.id)">
          <span class="ams-tiles__icon"><ams-icon [name]="t.icon" [size]="22" /></span>
          <b class="ams-tiles__title">{{ t.title }}</b>
          <span class="ams-tiles__line">{{ t.line }}</span>
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .ams-tiles {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: var(--s3);
    }
    .ams-tiles__tile {
      display: grid;
      grid-template-columns: auto 1fr;
      grid-template-areas: 'icon title' 'icon line';
      align-items: center;
      gap: var(--s1) var(--s3);
      text-align: start;
      padding: var(--s4);
      border-radius: var(--r-card);
      border: 1px solid var(--border-card);
      background: var(--surface);
      color: var(--text);
      font: inherit;
      cursor: pointer;
      min-height: 88px;
    }
    .ams-tiles__tile:hover {
      border-color: var(--accent-bd);
    }
    .ams-tiles__tile:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .ams-tiles__icon {
      grid-area: icon;
      display: grid;
      place-items: center;
      width: var(--s7);
      height: var(--s7);
      border-radius: var(--r-btn);
    }
    .ams-tiles__title {
      grid-area: title;
      font-size: var(--fs-desc);
      color: var(--heading);
    }
    .ams-tiles__line {
      grid-area: line;
      font-size: var(--fs-sm);
      color: var(--text-2);
    }
    .ams-tiles__tile--in .ams-tiles__icon {
      color: var(--tone-in);
      background: var(--tone-in-bg);
    }
    .ams-tiles__tile--out .ams-tiles__icon {
      color: var(--tone-out);
      background: var(--tone-out-bg);
    }
    .ams-tiles__tile--move .ams-tiles__icon {
      color: var(--tone-move);
      background: var(--tone-move-bg);
    }
    .ams-tiles__tile--none .ams-tiles__icon {
      color: var(--tone-none);
      background: var(--tone-none-bg);
    }
    @media (max-width: 560px) {
      .ams-tiles {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .ams-tiles__tile {
        grid-template-columns: 1fr;
        grid-template-areas: 'icon' 'title' 'line';
        justify-items: center;
        text-align: center;
      }
      .ams-tiles__line {
        display: none;
      }
    }
  `,
})
export class AmsActionTiles {
  readonly tiles = input.required<readonly ActionTile[]>();
  readonly label = input('ماذا تريد أن تسجّل؟');
  readonly picked = output<string>();
}
