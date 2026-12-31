import { CdkTrapFocus } from '@angular/cdk/a11y';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, model, output, signal } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, NOT_THE_PAGE } from '@ui/drawer/drawer';
import { AmsField } from '@ui/field/field';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { useTypedWork } from '@ui/overlay/typed-work';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';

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
  imports: [CdkTrapFocus, NgTemplateOutlet, AmsButton, AmsDrawer, AmsField],
  // Inside a detail page its side window is still an overlay, never the page's inline drawer.
  providers: NOT_THE_PAGE,
  template: `
    <!-- «إلغاء» is last; what cannot be undone leaves the first place empty and stands beside it. -->
    <ng-template #buttons>
      <span class="ams-reason-dialog__danger"><ams-button variant="danger" (click)="onConfirm()">{{ confirmLabel() }}</ams-button></span>
      <ams-button variant="secondary" (click)="onDismiss()">إلغاء</ams-button>
    </ng-template>
    @if (side) {
      <!-- BRD: the reason in the side window; the reason field takes the first focus. -->
      <div class="ams-side-window" [attr.data-testid]="open() ? 'reason-window' : null">
        <ams-drawer [open]="open()" [title]="title()" sizeKey="reason" initialSize="s" [describedBy]="description() ? descId : null" [dirty]="typed()" (closed)="onDismiss()">
          <div class="ams-side-window__body">
            @if (description()) {
              <p class="ams-reason-dialog__desc" [id]="descId">{{ description() }}</p>
            }
            <div cdkFocusInitial>
              <ams-field kind="textarea" [label]="fieldLabel()" [error]="said()" [value]="text()" (valueChange)="text.set($event ?? '')" />
            </div>
          </div>
          <div amsDrawerFoot class="ams-side-window__foot">
            <ng-container [ngTemplateOutlet]="buttons" />
          </div>
        </ams-drawer>
      </div>
    } @else if (open()) {
      <!-- A11Y-2: named by its title, focus trapped and returned on close, Escape = «إلغاء» (WEB-7: it never reaches a
           drawer underneath). -->
      <div class="ams-scrim">
        <div class="ams-reason-dialog" role="dialog" aria-modal="true" [attr.aria-labelledby]="titleId" (keydown.escape)="onEscape($event)" cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
          <h2 [id]="titleId">{{ title() }}</h2>
          <div class="ams-reason-dialog__body">
          @if (description()) {
            <p class="ams-reason-dialog__desc">{{ description() }}</p>
          }
          <ams-field kind="textarea" [label]="fieldLabel()" [error]="said()" [value]="text()" (valueChange)="text.set($event ?? '')" />
          </div>
          <div class="ams-reason-dialog__actions">
            <ng-container [ngTemplateOutlet]="buttons" />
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
  /** The longest reason the server keeps, when the caller knows it. */
  readonly maxLength = input<number | null>(null);

  readonly confirmed = output<string>();
  readonly dismissed = output<void>();

  protected readonly side = inject(AMS_WINDOW_PLACEMENT) === 'side';
  protected readonly titleId = `ams-reason-dialog-title-${++reasonDialogIds}`;
  protected readonly descId = `ams-reason-dialog-desc-${reasonDialogIds}`;
  private readonly overlay = useOverlay(() => this.open() && !this.side, 'reason-dialog');

  protected readonly text = signal('');
  protected readonly typed = computed(() => this.text().trim() !== '');

  constructor() {
    useTypedWork({ open: () => this.open() && !this.side, dirty: this.typed });
    useFocusReturn(() => this.open() && !this.side); // CW-6 / C-3
  }

  protected readonly touched = signal(false);
  protected readonly problem = computed(() => {
    const length = this.text().trim().length;
    const max = this.maxLength();
    if (!length) return 'هذا الحقل مطلوب.';
    return max !== null && length > max ? `السبب ${max} حرف على الأكثر، وكتبت ${length}.` : null;
  });

  /** What the field says under itself, once the person tried to confirm. */
  protected readonly said = computed(() => (this.touched() ? this.problem() : null));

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
    if (this.problem()) return;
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
