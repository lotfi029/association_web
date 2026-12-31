import { CdkTrapFocus } from '@angular/cdk/a11y';
import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, afterRenderEffect, computed, inject, input, model, output, signal, untracked } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, NOT_THE_PAGE } from '@ui/drawer/drawer';
import { AmsIcon } from '@ui/icon/icon';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { useTypedWork } from '@ui/overlay/typed-work';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';

let dialogIds = 0;

/**
 * RD2 (redesign v2, A6 / M1, plan §5b.1): the centred dialog for every SHORT form (six fields or fewer) and every confirm
 * of the module. `sm` 460 / `md` 620 / `lg` 880 on a scrim; below `bp-phone` a bottom sheet, full width, at most 92% of the
 * viewport (`dvh`, keyboard-safe), the primary button full width.
 *
 * Header: title + subtitle (the record) + ✕. Body: projected, scrolls inside the dialog. Footer: the primary button
 * first («حفظ», or «حذف نهائي» with `danger`), then «إلغاء»; with `showSave` off it is an information dialog with one
 * «إغلاق». Extra footer content: `[amsDialogFooter]`; another main button, before the save one: `[amsDialogMain]` with `quietSave`.
 *
 * Keyboard: Escape closes only when it is the top overlay (`useOverlay`); focus starts on the first field - on «إلغاء» for
 * a `danger` dialog (owner revision) - and returns to the opener (`useFocusReturn`). `dirty` makes every close (✕, «إلغاء»,
 * Escape, the scrim) ask «تجاهل التغييرات؟» inline first. `busy` disables both buttons while the caller's request runs.
 * BRD: under a route that provides `AMS_WINDOW_PLACEMENT` = `'side'` it is the side window (`ams-drawer`) instead.
 * The caller saves on `(saved)` and closes with `open.set(false)` (or `[(open)]`), so a failed save keeps it open.
 */
@Component({
  selector: 'ams-dialog',
  imports: [CdkTrapFocus, NgTemplateOutlet, AmsButton, AmsDrawer, AmsIcon],
  // Inside a detail page a dialog's side window is still an overlay, never the page's inline drawer.
  providers: NOT_THE_PAGE,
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
  /** The one button of a window with nothing to save (`showSave` off). */
  readonly closeLabel = input('إغلاق');
  readonly showSave = input(true);
  /** The caller brings the main button itself (`[amsDialogMain]`, the first one): the save button beside it is a normal one. */
  readonly quietSave = input(false);
  readonly busy = input(false);
  /** The save button is off until the caller has what a save needs (a list it must read first). */
  readonly saveDisabled = input(false);
  /** Left out: what is typed in it counts for a press on a push all the same (`typed-work.ts`), but closing it asks nothing. */
  readonly dirty = input<boolean | undefined>(undefined);
  readonly testId = input<string | null>(null);
  /** BRD: the record's own page - the side window's «فتح كصفحة» opens it (a centred dialog has no such button). */
  readonly pageLink = input<string | null>(null);

  /** The side window takes the whole screen on a phone (`ams-drawer` `fullOnPhone`); else it is the sheet. */
  readonly fullOnPhone = input(false);

  readonly saved = output<void>();
  readonly closed = output<void>();

  protected readonly side = inject(AMS_WINDOW_PLACEMENT) === 'side';
  protected readonly initialSize = computed(() => (({ sm: 's', md: 'm', lg: 'l' }) as const)[this.size()]);
  protected readonly titleId = `ams-dialog-title-${++dialogIds}`;
  protected readonly confirmingDiscard = signal(false);
  protected readonly primaryLabel = computed(() => this.saveLabel() ?? (this.danger() ? 'حذف نهائي' : 'حفظ'));
  private readonly overlay = useOverlay(() => this.open() && !this.side, 'dialog');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly fieldSelector = ['input:not([type=hidden]):not([disabled])', 'select', 'textarea', 'button']
    .map((s) => `${this.side ? '.ams-side-window__body' : '.ams-dialog__body'} ${s}`)
    .join(', ');
  private focusedFor = false;

  constructor() {
    useTypedWork({ open: () => this.open() && !this.side, dirty: this.dirty, busy: this.busy });
    useFocusReturn(() => this.open() && !this.side); // the side window returns focus itself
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
        const panel = this.host.querySelector<HTMLElement>(this.side ? '[data-testid="drawer-window"]' : '.ams-dialog');
        if (!panel) return;
        this.focusedFor = true;
        const target = this.danger()
          ? panel.querySelector<HTMLElement>('[data-dialog-cancel] button')
          : panel.querySelector<HTMLElement>(this.fieldSelector);
        const first = target ?? panel.querySelector<HTMLElement>('[data-dialog-cancel] button');
        // `cdkTrapFocusAutoCapture` (focus back to the opener on close) also focuses on open: point it at the same element.
        first?.setAttribute('cdkFocusInitial', '');
        first?.focus();
      });
    });
  }

  /** The side window's ✕, Escape or scrim. While «تجاهل التغييرات؟» is asked it waits for an answer, so a second Escape
   * never throws the edits away. */
  protected onSideClose(): void {
    if (!this.confirmingDiscard()) this.requestClose();
  }

  protected onSave(): void {
    if (this.busy() || this.saveDisabled()) return;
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
