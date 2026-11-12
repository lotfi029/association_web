import { afterNextRender, Component, effect, ElementRef, inject, Injector, input, model, output, untracked } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';

/**
 * FW (owner 2026-11-11): the floating window every «… جديد» opens - the REQUIRED fields only, then «المزيد من التفاصيل».
 *
 * - Default (`detailsInline`): the extra fields are projected as `[qcDetails]`; «المزيد من التفاصيل» grows the same
 *   window into the detailed view (`md`), keeping everything typed. The save button (default «حفظ»; a form passes its
 *   own wording) works from either view.
 * - `detailsInline = false`: the entity's full form is a page, a wizard or a drawer. «المزيد من التفاصيل» closes this
 *   window and emits `more`; the caller opens the full form with the typed values carried over.
 *
 * Built on `ams-dialog`: focus trap, Escape, the «تجاهل التغييرات؟» guard, a bottom sheet on a phone. The caller saves on
 * `(saved)` and closes with `open.set(false)`, so a failed save keeps the window open. Every opening starts quick.
 */
@Component({
  selector: 'ams-quick-create',
  imports: [AmsDialog, AmsButton],
  template: `
    <ams-dialog
      [(open)]="open"
      [title]="title()"
      [subtitle]="subtitle()"
      [size]="detailed() ? 'md' : 'sm'"
      [busy]="busy()"
      [dirty]="dirty()"
      [testId]="testId()"
      [saveLabel]="saveLabel()"
      (saved)="saved.emit()"
      (closed)="closed.emit()"
    >
      <div class="qc" [attr.data-view]="detailed() ? 'detailed' : 'quick'">
        <ng-content />
        @if (detailed()) {
          <div class="qc__details" data-testid="quick-details">
            <ng-content select="[qcDetails]" />
          </div>
        }
      </div>
      @if (showMore() && !detailed()) {
        <span amsDialogFooter class="qc__more">
          <ams-button variant="ghost" [disabled]="busy()" data-testid="quick-more" (click)="goMore()">{{ moreLabel() }}</ams-button>
        </span>
      }
    </ams-dialog>
  `,
  styles: `
    :host {
      display: contents;
    }
    .qc {
      display: grid;
      gap: var(--s3);
    }
    .qc__details {
      display: grid;
      gap: var(--s3);
      padding-top: var(--s3);
      border-top: 1px dashed var(--border);
    }
    /* A form that grows itself (a \`compact\` input on the shared form) projects no details. */
    .qc__details:empty {
      display: none;
    }
    .qc__more {
      margin-inline-start: auto;
    }
  `,
})
export class AmsQuickCreate {
  readonly open = model(false);
  /** The detailed view (the window grew). Two-way so a caller can open straight into it. */
  readonly detailed = model(false);
  /** Open straight into the detailed view (a form that also edits: editing shows every field). */
  readonly startDetailed = input(false);
  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
  readonly busy = input(false);
  readonly dirty = input(false);
  readonly testId = input<string | null>(null);
  readonly saveLabel = input('حفظ');
  readonly moreLabel = input('المزيد من التفاصيل');
  /** Off when the entity has no field beyond the required ones. */
  readonly showMore = input(true);
  /** False: the full form lives elsewhere - `more` is emitted and the window closes. */
  readonly detailsInline = input(true);

  readonly saved = output<void>();
  readonly more = output<void>();
  readonly closed = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    // Every opening starts quick, or detailed when the caller asks (an edit shows every field). Set on the opening
    // itself: a value bound while the window was closed would otherwise be wiped by the reset.
    effect(() => {
      const open = this.open();
      untracked(() => this.detailed.set(open && this.startDetailed()));
    });
  }

  protected goMore(): void {
    if (this.busy()) return;
    if (this.detailsInline()) {
      this.detailed.set(true);
      // The button goes away with the quick view: move focus to the first new field, so it never falls to the page
      // (where Escape and the focus trap no longer reach the window).
      afterNextRender(
        () => {
          const details = this.host.nativeElement.querySelector<HTMLElement>('[data-testid="quick-details"]');
          const field = details?.querySelector<HTMLElement>('input, select, textarea, button, [tabindex]:not([tabindex="-1"])');
          // A form that grows itself has no details slot: keep focus inside the window on its save button.
          (field ?? this.host.nativeElement.querySelector<HTMLElement>('[data-testid="dialog-save"] button'))?.focus();
        },
        { injector: this.injector },
      );
      return;
    }
    this.open.set(false);
    this.more.emit();
  }
}
