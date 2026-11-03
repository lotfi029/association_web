import { CdkTrapFocus } from '@angular/cdk/a11y';
import { Component, input, model } from '@angular/core';
import { AmsIcon } from '@ui/icon/icon';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';

let sheetIds = 0;

/**
 * RD2 (redesign v2, v1 U3, A2): the tablet/phone filter container - a side panel from the inline end at the drawer width,
 * a bottom sheet below `bp-phone` (full width, at most 92dvh). On the `OverlayStack` (Escape only when on top), focus
 * trapped and returned to the opener. Body: projected; footer: `[amsSheetFooter]`.
 */
@Component({
  selector: 'ams-sheet',
  imports: [CdkTrapFocus, AmsIcon],
  template: `
    @if (open()) {
      <div class="ams-sheet-scrim">
    <button type="button" class="ams-backdrop" tabindex="-1" aria-label="إغلاق" (click)="open.set(false)"></button>
        <div class="ams-sheet" (keydown.escape)="onEscape($event)" role="dialog" aria-modal="true" [attr.aria-labelledby]="titleId" [attr.data-testid]="testId()" cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
          <header class="ams-sheet__head">
            <h2 [id]="titleId">{{ title() }}</h2>
            <button type="button" class="ams-sheet__close" aria-label="إغلاق" (click)="open.set(false)"><ams-icon name="x" [size]="18" /></button>
          </header>
          <div class="ams-sheet__body"><ng-content /></div>
          <footer class="ams-sheet__foot"><ng-content select="[amsSheetFooter]" /></footer>
        </div>
      </div>
    }
  `,
  styleUrl: './sheet.scss',
  host: { style: 'display: contents' },
})
export class AmsSheet {
  readonly open = model(false);
  readonly title = input('فلاتر');
  readonly testId = input<string | null>(null);
  protected readonly titleId = `ams-sheet-title-${++sheetIds}`;
  private readonly overlay = useOverlay(() => this.open(), 'sheet');

  constructor() {
    useFocusReturn(() => this.open());
  }

  protected onEscape(event: Event): void {
    if (!this.overlay.isTop()) return;
    event.stopPropagation();
    event.preventDefault();
    this.open.set(false);
  }

}
