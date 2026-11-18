import { Component, input } from '@angular/core';

/**
 * W0 (web chain, rule 6): the printable region of a document or report. On screen it renders its content as-is;
 * on paper (`styles/_print.scss`) it is the only thing printed, on A4, under the association header
 * (the logo + «رواد للأعمال الخيرية» + the document title + its number/date line) and above optional signature lines.
 *
 * Usage: wrap the part of a drawer or report that should print, then call `window.print()` from a «طباعة»
 * button outside it.
 */
@Component({
  selector: 'ams-print-page',
  template: `
    <div class="ams-print">
      <div class="print-only ams-print__mark" aria-hidden="true">رواد للأعمال الخيرية</div>
      <header class="print-only ams-print__head">
        <img class="ams-print__logo" src="brand/rowad-logo.png" alt="" width="40" height="56" />
        <b class="ams-print__org">رواد للأعمال الخيرية</b>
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
    .ams-print__logo {
      display: block;
      margin: 0 auto 4px;
    }
    .ams-print__org {
      font-size: 18px;
      color: var(--print-navy);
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
      font-weight: 800;
      white-space: nowrap;
      color: var(--print-watermark);
      pointer-events: none;
      z-index: 1;
    }
    .ams-print__signs {
      margin-top: 28px;
      display: flex;
      justify-content: space-between;
      gap: 16px;
    }
  `,
})
export class AmsPrintPage {
  readonly title = input<string>('');
  readonly subtitle = input<string>('');
  /** Signature lines under the content (e.g. `['توقيع المسؤول', 'توقيع المورد']`). */
  readonly signatures = input<readonly string[]>([]);
}
