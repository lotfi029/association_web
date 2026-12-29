import { Component, inject, input } from '@angular/core';
import { AMS_PRINT_LETTERHEAD } from './print-letterhead';

/**
 * W0 (web chain, rule 6): the printable region of a document or report. On screen it renders its content as-is;
 * on paper (`styles/_print.scss`) it is the only thing printed, on A4, under the official letterhead (LH: Arabic lines
 * right, the logo centre, English lines left - `AMS_PRINT_LETTERHEAD`, edited in «بيانات الجمعية والترويسة») + the
 * document title + its number/date line, and above optional signature lines.
 *
 * Usage: wrap the part of a drawer or report that should print, then call `window.print()` from a «طباعة»
 * button outside it.
 */
@Component({
  selector: 'ams-print-page',
  template: `
    <div class="ams-print">
      <div class="print-only ams-print__mark" aria-hidden="true">{{ letterhead().name }}</div>
      <header class="print-only ams-print__head">
        <div class="ams-print__lh">
          <div class="ams-print__side ams-print__side--ar">
            @for (line of letterhead().arabicLines; track $index) {
              <span [class.ams-print__org]="line === letterhead().name">{{ line }}</span>
            }
          </div>
          <img class="ams-print__logo" [src]="letterhead().logoUrl" alt="" />
          <div class="ams-print__side ams-print__side--latin" dir="ltr">
            @for (line of letterhead().latinLines; track $index) {
              <span>{{ line }}</span>
            }
          </div>
        </div>
        @if (letterhead().contact) {
          <div class="ams-print__contact">{{ letterhead().contact }}</div>
        }
        <div class="ams-print__rule"></div>
        @if (title()) {
          <div class="ams-print__title">{{ title() }}</div>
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
    /* Design A («الخطاب الرسمي», as the PDF): the logo, the name in navy, a double navy rule, the title in teal and the
       applied filters in a light box; the name across every page, diagonal, at about 7 %. */
    .ams-print__head {
      text-align: center;
      margin-bottom: 12px;
    }
    .ams-print__lh {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      gap: 12px;
    }
    .ams-print__side {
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
    .ams-print__rule {
      margin-top: 6px;
      height: 4px;
      border-top: 2px solid var(--print-navy);
      border-bottom: 0.75px solid var(--print-navy);
    }
    .ams-print__title {
      font-size: 15px;
      font-weight: 700;
      margin-top: 6px;
      color: var(--print-teal);
    }
    .ams-print__sub {
      font-size: 11px;
      margin-top: 6px;
      padding: 4px 8px;
      border: 0.5px solid var(--print-line);
      color: var(--print-muted);
    }
    .ams-print__mark {
      position: fixed;
      top: 45%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(-35deg);
      font-size: 56px;
      font-weight: 700;
      white-space: nowrap;
      color: var(--print-watermark);
      pointer-events: none;
      z-index: 1;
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
  /** Signature lines under the content (e.g. `['توقيع المسؤول', 'توقيع المورد']`). */
  readonly signatures = input<readonly string[]>([]);
  /** Who signs with the name written too: a place for «الاسم» and one for «التوقيع» under each (e.g. `['سلَّم', 'استلم']`). */
  readonly signers = input<readonly string[]>([]);
}
