import { CdkTrapFocus } from '@angular/cdk/a11y';
import { Component, input, model, output, signal } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';

let reasonDialogIds = 0;

/**
 * M0. A modal asking for a required text reason — plan §3.5: "cancel / reject / discrepancy /
 * override" flows all through this one component, none of which exist yet in M0 (no module
 * screens). "It returns the text or null." is both true declaratively (`confirmed`/`dismissed`
 * outputs, the same shape `ams-drawer`'s own `closed` output already uses in this codebase) and
 * imperatively, via `request()`, for a caller that prefers `const reason = await dialog.request()`
 * over wiring two outputs.
 */
@Component({
  selector: 'ams-reason-dialog',
  imports: [CdkTrapFocus, AmsButton, AmsField],
  template: `
    @if (open()) {
      <!-- A11Y-2: named by its title, focus trapped and returned on close, Escape = «إلغاء» (WEB-7: it never reaches a
           drawer underneath). -->
      <div class="ams-scrim" role="dialog" aria-modal="true" [attr.aria-labelledby]="titleId" (keydown.escape)="onEscape($event)">
        <div class="ams-reason-dialog" cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
          <h2 [id]="titleId">{{ title() }}</h2>
          @if (description()) {
            <p class="ams-reason-dialog__desc">{{ description() }}</p>
          }
          <ams-field kind="textarea" [label]="fieldLabel()" [value]="text()" (valueChange)="text.set($any($event) ?? '')" />
          @if (touched() && !text().trim()) {
            <span class="ams-reason-dialog__error">هذا الحقل مطلوب.</span>
          }
          <div class="ams-reason-dialog__actions">
            <ams-button variant="secondary" (click)="onDismiss()">إلغاء</ams-button>
            <ams-button variant="danger" (click)="onConfirm()">{{ confirmLabel() }}</ams-button>
          </div>
        </div>
      </div>
    }
  `,
  styleUrl: './reason-dialog.scss',
  host: { style: 'display: contents' },
})
export class AmsReasonDialog {
  readonly open = model(false);
  readonly title = input<string>('سبب الإجراء');
  readonly description = input<string>('');
  readonly fieldLabel = input<string>('السبب');
  readonly confirmLabel = input<string>('تأكيد');

  readonly confirmed = output<string>();
  readonly dismissed = output<void>();

  protected readonly titleId = `ams-reason-dialog-title-${++reasonDialogIds}`;
  private readonly overlay = useOverlay(() => this.open(), 'reason-dialog');

  constructor() {
    useFocusReturn(() => this.open()); // CW-6 / C-3
  }

  protected readonly text = signal('');
  protected readonly touched = signal(false);

  private resolver: ((value: string | null) => void) | null = null;

  /** Opens the dialog and resolves once the user confirms (the trimmed reason text) or dismisses
   * (`null`). Resets any leftover text/touched state from a previous open. */
  request(): Promise<string | null> {
    this.text.set('');
    this.touched.set(false);
    this.open.set(true);
    return new Promise<string | null>((resolve) => {
      this.resolver = resolve;
    });
  }

  protected onConfirm(): void {
    this.touched.set(true);
    const value = this.text().trim();
    if (!value) return;
    this.open.set(false);
    this.confirmed.emit(value);
    this.settle(value);
  }

  protected onEscape(event: Event): void {
    event.stopPropagation();
    event.preventDefault();
    if (this.overlay.isTop()) this.onDismiss();
  }

  protected onDismiss(): void {
    this.open.set(false);
    this.dismissed.emit();
    this.settle(null);
  }

  private settle(value: string | null): void {
    this.resolver?.(value);
    this.resolver = null;
  }
}
