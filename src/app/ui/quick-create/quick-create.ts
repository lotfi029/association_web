import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, model, output, signal, untracked } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDrawer, NOT_THE_PAGE } from '@ui/drawer/drawer';
import { AMS_WINDOW_PLACEMENT, type WindowPlacement } from '@ui/overlay/window-placement';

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
 *
 * FRD `placement`: `'centre'` (default) is the dialog above. `'side'` renders the same form inside `ams-drawer` (the SFW
 * side window, a bottom sheet on a phone): no «فتح كصفحة» (nothing is saved yet), size key `<formKey>-create`, first size
 * `'m'`. Escape, the scrim and ✕ go through the same «تجاهل التغييرات؟» guard; the buttons sit in the window's footer.
 * The buttons at the bottom are one order everywhere: the main one, «المزيد من التفاصيل», then «إلغاء» last.
 * `secondLabel` adds a second primary action (`second`): it comes first and primary («ترحيل الآن»), the save button
 * («حفظ كمسودة») turns secondary.
 */
@Component({
  selector: 'ams-quick-create',
  imports: [AmsDialog, AmsButton, AmsDrawer, NgTemplateOutlet],
  // Inside a detail page its side window is still an overlay, never the page's inline drawer.
  providers: NOT_THE_PAGE,
  template: `
    <ng-template #fields>
      <div class="qc" [attr.data-view]="detailed() ? 'detailed' : 'quick'">
        <ng-content />
        @if (detailed()) {
          <div class="qc__details" data-testid="quick-details">
            <ng-content select="[qcDetails]" />
          </div>
        }
      </div>
    </ng-template>
    <ng-template #save>
      <span class="qc-side__act" [class.qc-side__act--danger]="danger()"><ams-button [variant]="secondLabel() ? 'secondary' : danger() ? 'danger' : 'primary'" [disabled]="busy() || saveDisabled()" data-testid="dialog-save" (click)="onSave()">{{ saveLabel() }}</ams-button></span>
    </ng-template>
    @if (effectivePlacement() === 'side') {
      <!-- The test id covers the footer too, as in the dialog; a form that names its own placement keeps it on the body. -->
      <div class="qc-window" [attr.data-testid]="open() && !placement() ? testId() : null">
        <ams-drawer [tallOnPhone]="routePlacement === 'side'" [fullOnPhone]="fullOnPhone()" [open]="open()" [title]="title()" [sizeKey]="sizeKey()" initialSize="m" [pageLink]="null" [dirty]="dirty()" [busy]="busy()" [staysAfterSave]="false" (closed)="requestClose()">
          <div class="qc-side" [attr.data-testid]="placement() ? testId() : null">
            @if (subtitle()) {
              <p class="qc-side__sub">{{ subtitle() }}</p>
            }
            <ng-container [ngTemplateOutlet]="fields" />
          </div>
          <div amsDrawerFoot class="qc-side__foot" [class.qc-side__foot--full]="fullOnPhone()">
            @if (confirmingDiscard()) {
              <div class="qc-side__discard" role="alert" data-testid="dialog-discard">
                <span>{{ discardText() }}</span>
                <ams-button variant="danger" (click)="close()">تجاهل</ams-button>
                <ams-button variant="secondary" (click)="confirmingDiscard.set(false)">متابعة التعديل</ams-button>
              </div>
            }
            @if (secondLabel()) {
              <span class="qc-side__act"><ams-button variant="primary" [disabled]="busy() || secondDisabled()" data-testid="quick-second" (click)="onSecond()">{{ secondLabel() }}</ams-button></span>
            }
            @if (!danger()) {
              <ng-container [ngTemplateOutlet]="save" />
            }
            @if (showMore() && !detailed()) {
              <ams-button variant="ghost" [disabled]="busy()" data-testid="quick-more" (click)="goMore()">{{ moreLabel() }}</ams-button>
            }
            @if (danger()) {
              <ng-container [ngTemplateOutlet]="save" />
            }
            <ams-button variant="secondary" [disabled]="busy()" data-testid="dialog-cancel" (click)="requestClose()">إلغاء</ams-button>
          </div>
        </ams-drawer>
      </div>
    } @else {
    <ams-dialog
      [(open)]="open"
      [title]="title()"
      [subtitle]="subtitle()"
      [size]="detailed() ? 'md' : 'sm'"
      [busy]="busy()"
      [dirty]="dirty()"
      [danger]="danger()"
      [testId]="testId()"
      [saveLabel]="saveLabel()"
      [quietSave]="!!secondLabel()"
      (saved)="onSave()"
      (closed)="closed.emit()"
    >
      <ng-container [ngTemplateOutlet]="fields" />
      @if (secondLabel()) {
        <span amsDialogMain>
          <ams-button variant="primary" [disabled]="busy() || secondDisabled()" data-testid="quick-second" (click)="onSecond()">{{ secondLabel() }}</ams-button>
        </span>
      }
      @if (showMore() && !detailed()) {
        <span amsDialogFooter>
          <ams-button variant="ghost" [disabled]="busy()" data-testid="quick-more" (click)="goMore()">{{ moreLabel() }}</ams-button>
        </span>
      }
    </ams-dialog>
    }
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
    .qc-window {
      display: contents;
      --drawer-z: var(--z-dialog-2);
    }
    .qc-side {
      display: grid;
      gap: var(--s3);
    }
    .qc-side__sub {
      margin: 0;
      color: var(--text-2);
    }
    .qc-side__foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s2);
      width: 100%;
    }
    .qc-side__act {
      display: contents;
    }
    /* What takes something away leaves the first place empty and stands beside «إلغاء». */
    .qc-side__act--danger {
      display: block;
      margin-inline-start: auto;
    }
    /* bp-phone: the main button (the first one) takes the whole row, as in the dialog. */
    @media (max-width: 560px) {
      .qc-side__foot--full > .qc-side__act:first-of-type:not(.qc-side__act--danger) {
        flex: 1 1 100%;
        display: flex;
        flex-direction: column;
      }
    }
    .qc-side__discard {
      flex-basis: 100%;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s2);
      padding: var(--s2) var(--s3);
      border-radius: var(--r-btn);
      background: var(--warning-bg);
      color: var(--warning);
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
  /** Left out: what is typed in it counts for a press on a push all the same (`typed-work.ts`), but closing it asks nothing. */
  readonly dirty = input<boolean | undefined>(undefined);
  readonly testId = input<string | null>(null);
  readonly saveLabel = input('حفظ');
  /** Saving takes something away (denying a permission): its button is red. */
  readonly danger = input(false);
  /** The save button is off for now (an amount whose check has not answered yet, or that the server refuses). */
  readonly saveDisabled = input(false);
  readonly moreLabel = input('المزيد من التفاصيل');
  /** Off when the entity has no field beyond the required ones. */
  readonly showMore = input(true);
  /** False: the full form lives elsewhere - `more` is emitted and the window closes. */
  readonly detailsInline = input(true);
  /** FRD: `'side'` opens the form in the side window (Finance creates); `'centre'` is the dialog. BRD: unset follows the
   * route (`AMS_WINDOW_PLACEMENT`). */
  readonly placement = input<WindowPlacement | null>(null);
  /** FRD: the form's name for the side window's remembered size (`ams.win.<formKey>-create`). */
  readonly formKey = input('form');
  /** The side window takes the whole screen on a phone (`ams-drawer` `fullOnPhone`), its main button across the foot; else
   * it is the sheet. */
  readonly fullOnPhone = input(false);
  /** FRD: a second primary action next to save («ترحيل الآن»); none = absent. */
  readonly secondLabel = input<string | null>(null);
  /** That second action is off for now (what it will do is still being worked out); saving is not. */
  readonly secondDisabled = input(false);
  /** What the side window asks before it drops unsaved edits (a form that already saved a draft says that it stays). */
  readonly discardText = input('تجاهل التغييرات؟');

  readonly saved = output<void>();
  readonly more = output<void>();
  readonly closed = output<void>();
  readonly second = output<void>();

  protected readonly routePlacement = inject(AMS_WINDOW_PLACEMENT);
  protected readonly effectivePlacement = computed(() => this.placement() ?? this.routePlacement);
  protected readonly sizeKey = computed(() => `${this.formKey()}-create`);
  protected readonly confirmingDiscard = signal(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    // Every opening starts quick, or detailed when the caller asks (an edit shows every field). Set on the opening
    // itself: a value bound while the window was closed would otherwise be wiped by the reset.
    effect(() => {
      const open = this.open();
      untracked(() => {
        this.detailed.set(open && this.startDetailed());
        if (!open) this.confirmingDiscard.set(false);
      });
    });
  }

  protected onSave(): void {
    if (this.busy() || this.saveDisabled()) return;
    this.saved.emit();
  }

  protected onSecond(): void {
    if (this.busy() || this.secondDisabled()) return;
    this.second.emit();
  }

  /** The side window's close request (✕, «إلغاء», Escape, the scrim): asks first when there are unsaved edits. */
  protected requestClose(): void {
    if (this.busy()) return;
    if (this.dirty() && !this.confirmingDiscard()) {
      this.confirmingDiscard.set(true);
      return;
    }
    this.close();
  }

  protected close(): void {
    this.confirmingDiscard.set(false);
    this.open.set(false);
    this.closed.emit();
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
