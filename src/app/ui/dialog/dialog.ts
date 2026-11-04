import { CdkTrapFocus } from '@angular/cdk/a11y';
import { Component, ElementRef, afterRenderEffect, computed, inject, input, model, output, signal, untracked } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';

let dialogIds = 0;

/**
 * RD2 (redesign v2, A6 / M1, plan §5b.1): the centred dialog for every SHORT form (six fields or fewer) and every confirm
 * of the module. `sm` 460 / `md` 620 / `lg` 880 on a scrim; below `bp-phone` a bottom sheet, full width, at most 92% of the
 * viewport (`dvh`, keyboard-safe), the primary button full width.
 *
 * Header: title + subtitle (the record) + ✕. Body: projected, scrolls inside the dialog. Footer: the primary button
 * first («حفظ», or «حذف نهائي» with `danger`), then «إلغاء»; with `showSave` off it is an information dialog with one
 * «إغلاق». Extra footer content: `[amsDialogFooter]`.
 *
 * Keyboard: Escape closes only when it is the top overlay (`useOverlay`); focus starts on the first field - on «إلغاء» for
 * a `danger` dialog (owner revision) - and returns to the opener (`useFocusReturn`). `dirty` makes every close (✕, «إلغاء»,
 * Escape, the scrim) ask «تجاهل التغييرات؟» inline first. `busy` disables both buttons while the caller's request runs.
 * The caller saves on `(saved)` and closes with `open.set(false)` (or `[(open)]`), so a failed save keeps it open.
 */
@Component({
  selector: 'ams-dialog',
  imports: [CdkTrapFocus, AmsButton, AmsIcon],
  templateUrl: './dialog.html',
  styleUrl: './dialog.scss',
  host: { style: 'display: contents' },
})
export class AmsDialog {
  readonly open = model(false);
  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
  /** `lg` (~880px): a read view with tables (SPM «التفاصيل»). */
  readonly size = input<'sm' | 'md' | 'lg'>('sm');
  readonly danger = input(false);
  readonly saveLabel = input<string | null>(null);
  readonly cancelLabel = input('إلغاء');
  readonly showSave = input(true);
  readonly busy = input(false);
  readonly dirty = input(false);
  readonly testId = input<string | null>(null);

  readonly saved = output<void>();
  readonly closed = output<void>();

  protected readonly titleId = `ams-dialog-title-${++dialogIds}`;
  protected readonly confirmingDiscard = signal(false);
  protected readonly primaryLabel = computed(() => this.saveLabel() ?? (this.danger() ? 'حذف نهائي' : 'حفظ'));
  private readonly overlay = useOverlay(() => this.open(), 'dialog');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private focusedFor = false;

  constructor() {
    useFocusReturn(() => this.open());
    // First focus once per opening: the first field, or «إلغاء» on a danger dialog.
    afterRenderEffect(() => {
      const isOpen = this.open();
      untracked(() => {
        if (!isOpen) {
          this.focusedFor = false;
          this.confirmingDiscard.set(false);
          return;
        }
        if (this.focusedFor) return;
        const panel = this.host.querySelector<HTMLElement>('.ams-dialog');
        if (!panel) return;
        this.focusedFor = true;
        const target = this.danger()
          ? panel.querySelector<HTMLElement>('[data-dialog-cancel] button')
          : panel.querySelector<HTMLElement>('.ams-dialog__body input:not([type=hidden]):not([disabled]), .ams-dialog__body select, .ams-dialog__body textarea, .ams-dialog__body button');
        const first = target ?? panel.querySelector<HTMLElement>('[data-dialog-cancel] button');
        // `cdkTrapFocusAutoCapture` (focus back to the opener on close) also focuses on open: point it at the same element.
        first?.setAttribute('cdkFocusInitial', '');
        first?.focus();
      });
    });
  }

  protected onSave(): void {
    if (this.busy()) return;
    this.saved.emit();
    if (!this.showSave()) this.close(true);
  }

  /** A close request (✕, «إلغاء», Escape, the scrim): asks first when there are unsaved edits. */
  protected requestClose(): void {
    if (this.busy()) return;
    if (this.dirty() && !this.confirmingDiscard()) {
      this.confirmingDiscard.set(true);
      return;
    }
    this.close(true);
  }

  protected onEscape(event: Event): void {
    if (!this.overlay.isTop()) return;
    event.stopPropagation();
    event.preventDefault();
    if (this.confirmingDiscard()) {
      this.confirmingDiscard.set(false);
      return;
    }
    this.requestClose();
  }


  protected keepEditing(): void {
    this.confirmingDiscard.set(false);
  }

  close(emit = true): void {
    this.confirmingDiscard.set(false);
    this.open.set(false);
    if (emit) this.closed.emit();
  }
}
