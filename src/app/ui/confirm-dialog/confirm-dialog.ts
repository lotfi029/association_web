import { CdkTrapFocus } from '@angular/cdk/a11y';
import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, input, model, output } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, NOT_THE_PAGE } from '@ui/drawer/drawer';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { useTypedWork } from '@ui/overlay/typed-work';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';

let confirmDialogIds = 0;

/**
 * BS-W3: a yes/no confirmation (removing an attachment, deleting a beneficiary) — the `ams-reason-dialog` shape without
 * the text field. `role="dialog" aria-modal="true"` named by its title and described by its text, focus trapped
 * (`CdkTrapFocus`, the safe «رجوع» first) and returned to the opener on close, Escape = «رجوع» only when it is the top
 * overlay (`useOverlay`), never reaching a drawer underneath. `request()` resolves `true` on confirm, `false` otherwise.
 * `busy` keeps it open with both buttons disabled while the caller's request runs.
 */
@Component({
  selector: 'ams-confirm-dialog',
  imports: [CdkTrapFocus, NgTemplateOutlet, AmsButton, AmsDrawer],
  // Inside a detail page its side window is still an overlay, never the page's inline drawer.
  providers: NOT_THE_PAGE,
  template: `
    <ng-template #content><ng-content /></ng-template>
    <!-- «إلغاء» is last and takes the first focus. What cannot be undone leaves the first place empty and stands beside it. -->
    <ng-template #buttons>
      <span [class.ams-confirm-dialog__danger]="danger()"><ams-button [variant]="danger() ? 'danger' : 'primary'" [disabled]="busy()" (click)="onConfirm()">{{ confirmLabel() }}</ams-button></span>
      <span cdkFocusInitial><ams-button variant="secondary" [disabled]="busy()" (click)="onDismiss()">{{ cancelLabel() }}</ams-button></span>
    </ng-template>
    @if (side) {
      <!-- BRD: the confirmation in the side window; the safe «رجوع» takes the first focus. -->
      <div class="ams-side-window" [attr.data-testid]="open() ? 'confirm-window' : null">
        <ams-drawer [open]="open()" [title]="title()" sizeKey="confirm" initialSize="s" [describedBy]="description() ? descId : null" [busy]="busy()" [staysAfterSave]="false" (closed)="onSideClose()">
          <div class="ams-side-window__body">
            @if (description()) {
              <p class="ams-confirm-dialog__desc" [id]="descId">{{ description() }}</p>
            }
            <ng-container [ngTemplateOutlet]="content" />
          </div>
          <div amsDrawerFoot class="ams-side-window__foot">
            <ng-container [ngTemplateOutlet]="buttons" />
          </div>
        </ams-drawer>
      </div>
    } @else if (open()) {
      <div class="ams-scrim">
        <div
          class="ams-confirm-dialog"
          role="dialog"
          aria-modal="true"
          [attr.aria-labelledby]="titleId"
          [attr.aria-describedby]="description() ? descId : null"
          (keydown.escape)="onEscape($event)"
          cdkTrapFocus
          [cdkTrapFocusAutoCapture]="true"
        >
          <h2 [id]="titleId">{{ title() }}</h2>
          <div class="ams-confirm-dialog__body">
            @if (description()) {
              <p class="ams-confirm-dialog__desc" [id]="descId">{{ description() }}</p>
            }
            <ng-container [ngTemplateOutlet]="content" />
          </div>
          <div class="ams-confirm-dialog__actions">
            <ng-container [ngTemplateOutlet]="buttons" />
          </div>
        </div>
      </div>
    }
  `,
  styleUrl: './confirm-dialog.scss',
  host: { style: 'display: contents' },
})
export class AmsConfirmDialog {
  readonly open = model(false);
  readonly title = input<string>('تأكيد');
  readonly description = input<string>('');
  readonly confirmLabel = input<string>('تأكيد');
  readonly cancelLabel = input<string>('رجوع');
  readonly danger = input(true);
  readonly busy = input(false);

  readonly confirmed = output<void>();
  readonly dismissed = output<void>();

  protected readonly side = inject(AMS_WINDOW_PLACEMENT) === 'side';
  protected readonly titleId = `ams-confirm-dialog-title-${++confirmDialogIds}`;
  protected readonly descId = `ams-confirm-dialog-desc-${confirmDialogIds}`;
  private readonly overlay = useOverlay(() => this.open() && !this.side, 'confirm-dialog');
  private resolver: ((value: boolean) => void) | null = null;

  constructor() {
    useTypedWork({ open: () => this.open() && !this.side, dirty: () => undefined, busy: this.busy });
    useFocusReturn(() => this.open() && !this.side);
  }

  /** Opens the dialog; resolves `true` on confirm, `false` on «رجوع» / Escape. */
  request(): Promise<boolean> {
    this.open.set(true);
    return new Promise<boolean>((resolve) => {
      this.resolver = resolve;
    });
  }

  /** Closes it from the caller (after a busy confirm finished). */
  close(): void {
    this.open.set(false);
  }

  protected onConfirm(): void {
    if (this.busy()) return;
    this.confirmed.emit();
    this.settle(true);
  }

  protected onEscape(event: Event): void {
    event.stopPropagation();
    event.preventDefault();
    if (this.overlay.isTop() && !this.busy()) this.onDismiss();
  }

  protected onSideClose(): void {
    if (!this.busy()) this.onDismiss();
  }

  protected onDismiss(): void {
    this.open.set(false);
    this.dismissed.emit();
    this.settle(false);
  }

  private settle(value: boolean): void {
    this.resolver?.(value);
    this.resolver = null;
  }
}
