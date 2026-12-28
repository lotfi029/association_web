import { Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

/** NWF N3/N5: one need a document was made for (`DocumentNeedChip` / `TransactionNeedChip`). A hidden one (a medical
 * need the caller can't read) has no id and no number. */
export interface NeedChipItem {
  readonly id: string | null;
  readonly number: string | null;
  readonly hidden: boolean;
}

/**
 * NWF N5 slice B (05 "Chips in other windows"): the needs a stock issue, lending, purchase order or expense was made for.
 * One need: «احتياج NED-…» (a link to the need's page). More than one: «<label>: n» with a popover listing each. A hidden
 * need reads «احتياج محجوب» and is never a link. Nothing renders without needs.
 */
@Component({
  selector: 'ams-need-chips',
  imports: [RouterLink],
  template: `
    @if (needs().length === 1) {
      @let n = needs()[0];
      @if (n.hidden || !n.id) {
        <span class="ams-needchip ams-needchip--hidden" data-testid="need-chip-hidden">احتياج محجوب</span>
      } @else {
        <a class="ams-needchip" [routerLink]="['/beneficiaries/needs', n.id]" data-testid="need-chip">احتياج <span dir="ltr">{{ n.number }}</span></a>
      }
    } @else if (needs().length > 1) {
      <span class="ams-needchip-wrap">
        <button type="button" class="ams-needchip" [attr.aria-expanded]="open()" (click)="open.set(!open())" data-testid="need-chip-count">
          {{ label() }}: <span dir="ltr">{{ needs().length }}</span>
        </button>
        @if (open()) {
          <ul class="ams-needchip__pop" data-testid="need-chip-list">
            @for (n of needs(); track $index) {
              <li>
                @if (n.hidden || !n.id) {
                  <span class="ams-needchip__hidden">احتياج محجوب</span>
                } @else {
                  <a [routerLink]="['/beneficiaries/needs', n.id]" dir="ltr">{{ n.number }}</a>
                }
              </li>
            }
            @if (hiddenCount() > 0 && hiddenCount() === needs().length) {
              <li class="ams-needchip__hidden">لا يمكن عرض هذه الاحتياجات.</li>
            }
          </ul>
        }
      </span>
    }
  `,
  styles: `
    :host {
      display: inline-block;
    }
    .ams-needchip-wrap {
      position: relative;
      display: inline-block;
    }
    .ams-needchip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: var(--ctl-h-auto);
      padding: 0 12px;
      border: 1px solid var(--accent-bd);
      border-radius: var(--r-pill);
      background: var(--accent-bg);
      color: var(--accent-fg);
      font: inherit;
      font-size: var(--fs-sm);
      text-decoration: none;
      cursor: pointer;
    }
    .ams-needchip--hidden {
      border-color: var(--border);
      background: var(--surface);
      color: var(--text-3);
      cursor: default;
    }
    .ams-needchip__pop {
      position: absolute;
      inset-inline-start: 0;
      top: calc(100% + 4px);
      z-index: 5;
      min-width: 12rem;
      max-height: 16rem;
      overflow-y: auto;
      margin: 0;
      padding: 8px 12px;
      list-style: none;
      border: 1px solid var(--border);
      border-radius: var(--r-card);
      background: var(--surface);
      box-shadow: var(--shadow-pop);
      display: grid;
      gap: 4px;
    }
    .ams-needchip__hidden {
      color: var(--text-3);
    }
  `,
})
export class AmsNeedChips {
  readonly needs = input<readonly NeedChipItem[]>([]);
  /** The count chip's label: «لاحتياجات» (a purchase order) or «احتياجات» (an expense, an issue). */
  readonly label = input('احتياجات');
  protected readonly open = signal(false);
  protected readonly hiddenCount = computed(() => this.needs().filter((n) => n.hidden).length);
}
