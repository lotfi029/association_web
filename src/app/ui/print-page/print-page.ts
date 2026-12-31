import { Component, inject, input } from '@angular/core';
import { AmsBrandMark } from '@ui/brand-mark/brand-mark';
import { AMS_PRINT_LETTERHEAD } from './print-letterhead';

/**
 * W0 (web chain, rule 6): the printable region of a document or report. On screen it renders its content as-is;
 * on paper (`styles/_print.scss`) it is the only thing printed, on A4, under the official letterhead (LH: Arabic lines
 * right, the logo centre, English lines left - `AMS_PRINT_LETTERHEAD`, edited in «بيانات الجمعية والترويسة») + the
 * document title + its number/date line, and above optional signature lines. A `report` has no logo in its letterhead.
 *
 * Usage: wrap the part of a drawer or report that should print, then call `window.print()` from a «طباعة»
 * button outside it.
 */
@Component({
  selector: 'ams-print-page',
  imports: [AmsBrandMark],
  template: `
    <div class="ams-print">
      <div class="print-only ams-print__sheet" aria-hidden="true"><ams-brand-mark [height]="674" /></div>
      <header class="print-only ams-print__head">
        <div class="ams-print__lh">
          <div class="ams-print__side ams-print__side--ar">
            @for (line of letterhead().arabicLines; track $index) {
              <span [class.ams-print__org]="line === letterhead().name">{{ line }}</span>
            }
          </div>
          @if (!report()) {
            <img class="ams-print__logo" [src]="letterhead().logoUrl" alt="" />
          }
          <div class="ams-print__side ams-print__side--latin" dir="ltr">
            @for (line of letterhead().latinLines; track $index) {
              <span>{{ line }}</span>
            }
          </div>
        </div>
        @if (letterhead().contact) {
          <div class="ams-print__contact">{{ letterhead().contact }}</div>
        }
        @if (title()) {
          <div class="ams-print__titlerow">
            <div class="ams-print__title">{{ title() }}</div>
          </div>
        }
        @if (subtitle()) {
          <div class="ams-print__sub">{{ subtitle() }}</div>
        }
      </header>
      <ng-content />
      @if (signatures().length > 0) {
        <footer class="print-only ams-print__signs">
          @for (who of signatures(); track who) {
            <span>{{ who }}: ____________</span>
          }
        </footer>
      }
      @if (signers().length > 0) {
        <footer class="print-only ams-print__signers">
          @for (who of signers(); track who) {
            <div class="ams-print__signer">
              <strong>{{ who }}</strong
              >&ngsp;<span>الاسم: ______________________</span>&ngsp;<span>التوقيع: ______________________</span>
            </div>
          }
        </footer>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    /* «ج · الإطار»: a double frame round every page, the title in a box between two double lines, and the logo as a
       watermark in the middle of every page. */
    .ams-print__head {
      text-align: center;
      margin-bottom: 12px;
    }
    .ams-print__lh {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .ams-print__side {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 11px;
      font-weight: 700;
      color: var(--print-navy);
    }
    .ams-print__side--ar {
      text-align: right;
    }
    .ams-print__side--latin {
      text-align: left;
    }
    .ams-print__logo {
      display: block;
      max-width: 64px;
      max-height: 64px;
      object-fit: contain;
    }
    .ams-print__org {
      font-size: 14px;
    }
    .ams-print__contact {
      margin-top: 4px;
      font-size: 10px;
      color: var(--print-muted);
    }
    .ams-print__titlerow {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-top: 10px;
    }
    .ams-print__titlerow::before,
    .ams-print__titlerow::after {
      content: '';
      flex: 1;
      min-width: 24px;
      height: 4px;
      box-sizing: border-box;
      border-block: 1px solid var(--print-teal);
    }
    .ams-print__title {
      padding: 4px 20px;
      border: 1.5px solid var(--print-navy);
      font-size: 15px;
      font-weight: 800;
      color: var(--print-navy);
    }
    .ams-print__sub {
      font-size: 11px;
      margin-top: 8px;
      padding: 4px 8px;
      border: 1px solid var(--print-line);
      color: var(--print-muted);
    }
    /* Fixed: the browser draws it again on every page, as large as the page inside its margins. Under the text (the print
       sheet makes the paper a layer of its own, and keeps the text clear of the frame). */
    .ams-print__sheet {
      position: fixed;
      inset: 0;
      z-index: -1;
      box-sizing: border-box;
      border: 2px solid var(--print-navy);
      color: var(--print-watermark);
      pointer-events: none;
    }
    .ams-print__sheet::before {
      content: '';
      position: absolute;
      inset: 4px;
      border: 1px solid var(--print-teal);
    }
    .ams-print__signs {
      margin-top: 28px;
      justify-content: space-between;
      gap: 16px;
    }
    .ams-print__signers {
      margin-top: 28px;
      grid-auto-flow: column;
      grid-auto-columns: 1fr;
      gap: 24px;
      break-inside: avoid;
    }
    .ams-print__signer {
      display: grid;
      gap: 14px;
    }
    /* Only on paper: a display set outside this wins over .print-only and shows the lines on screen. */
    @media print {
      .ams-print .ams-print__sheet {
        display: grid;
        place-items: center;
      }
      .ams-print .ams-print__signs {
        display: flex;
      }
      .ams-print .ams-print__signers {
        display: grid;
      }
    }
  `,
})
export class AmsPrintPage {
  protected readonly letterhead = inject(AMS_PRINT_LETTERHEAD);
  readonly title = input<string>('');
  readonly subtitle = input<string>('');
  /** A report: no logo in the letterhead, only the watermark. */
  readonly report = input(false);
  /** Signature lines under the content (e.g. `['توقيع المسؤول', 'توقيع المورد']`). */
  readonly signatures = input<readonly string[]>([]);
  /** Who signs with the name written too: a place for «الاسم» and one for «التوقيع» under each (e.g. `['سلَّم', 'استلم']`). */
  readonly signers = input<readonly string[]>([]);
}
