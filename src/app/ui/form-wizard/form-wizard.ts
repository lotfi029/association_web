import { CdkTrapFocus } from '@angular/cdk/a11y';
import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  Directive,
  ElementRef,
  TemplateRef,
  afterRenderEffect,
  computed,
  contentChildren,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AMS_DRAWER_PAGE, AmsDrawer } from '@ui/drawer/drawer';
import { AmsIcon } from '@ui/icon/icon';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { useTypedWork } from '@ui/overlay/typed-work';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';

/** One step of the wizard. `review` = the read-only summary step (shown last, «قبل الحفظ»); `optional` = «اختياري». */
export interface WizardStep {
  readonly key: string;
  readonly title: string;
  readonly optional?: boolean;
  readonly review?: boolean;
}

/** Field → Arabic message, for one step. */
export type WizardErrors = Readonly<Record<string, string>>;

/** M7: where a server error lands - its step and (optionally) the field under which its `detail` is shown. */
export interface WizardErrorTarget {
  readonly step: string;
  readonly field?: string;
}

/** The ProblemDetails fields the wizard reads from a failed save. */
export interface WizardProblem {
  readonly title?: string | null;
  readonly detail?: string | null;
  readonly errors?: Readonly<Record<string, readonly string[]>> | null;
}

/** `<ng-template amsWizardStep="basic">` - one step's fields, keyed by the step's `key`. */
@Directive({ selector: 'ng-template[amsWizardStep]' })
export class AmsWizardStep {
  readonly key = input.required<string>({ alias: 'amsWizardStep' });
  readonly templateRef = inject(TemplateRef);
}

type StepState = 'required' | 'optional' | 'done' | 'invalid' | 'review';

const STATE_LABEL: Readonly<Record<StepState, string>> = {
  required: 'مطلوب',
  optional: 'اختياري',
  done: 'مكتمل',
  invalid: 'ناقص',
  review: 'قبل الحفظ',
};

let wizardIds = 0;

/**
 * RD2 (redesign v2, A6 / M6, plan §5b.1): the stepped window for every LONG form of the module (more than six
 * fields, or a list inside). Since the BEN redesign (dialog style 2) it is a centred floating window - 880px on desktop,
 * 720px on a tablet, full screen on a phone - animated once, on open, never per step.
 *
 * Header: title + subtitle + «الخطوة n من m» and a progress bar. A horizontal step bar (a segmented bar on a phone):
 * number or ✓, title and state - مطلوب · اختياري · مكتمل · ناقص (red) · قبل الحفظ. The pane shows the step's title and its projected fields
 * (`<ng-template amsWizardStep="key">`). Footer: «التالي» / «السابق» / «حفظ» on the last step / «حفظ الآن» when editing
 * (not on the last step) / «إلغاء».
 *
 * Rules:
 * - «التالي» checks the current step (`validate(key)` → field errors); «حفظ» checks every step and jumps to the first
 *   one with errors. Errors show under each field (`error(field)` → `ams-field [error]`, red border); focus moves to the
 *   first one; a field's error clears as the user edits it (`ams-field`).
 * - A step in the list: backwards always; forwards only through steps that check clean; any step in `edit` mode.
 * - M7: a failed save → `applyServerError(problem)`: the ProblemDetails `title` (the error code) or a field key is looked up
 *   in `errorMap`; the wizard jumps to that step, shows the server's Arabic `detail` under the field and marks the step
 *   «ناقص». An unmapped error shows above the footer.
 * - Closing with `dirty` edits asks «تجاهل التغييرات؟» first. Escape closes only when it is the top overlay; focus returns
 *   to the opener.
 * - ≤ bp-narrow: a 640px panel with the steps as a horizontal strip on top; bp-phone: full screen (`100dvh`), only the
 *   current step named in the strip, the primary button full width.
 */
@Component({
  selector: 'ams-form-wizard',
  imports: [CdkTrapFocus, NgTemplateOutlet, AmsButton, AmsDrawer, AmsIcon],
  // Inside a detail page its side window is still an overlay, never the page's inline drawer.
  providers: [{ provide: AMS_DRAWER_PAGE, useValue: null }],
  templateUrl: './form-wizard.html',
  styleUrl: './form-wizard.scss',
  host: { style: 'display: contents' },
})
export class AmsFormWizard {
  readonly open = model(false);
  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
  readonly mode = input<'create' | 'edit'>('create');
  readonly steps = input.required<readonly WizardStep[]>();
  /** The step's field errors (empty = the step is valid). A review step is never checked. */
  readonly validate = input<(stepKey: string) => WizardErrors>(() => ({}));
  /** M7: an error code (ProblemDetails `title`) or a field key → its step and field. */
  readonly errorMap = input<Readonly<Record<string, WizardErrorTarget>>>({});
  readonly busy = input(false);
  /** Left out: what is typed in it counts for a press on a push all the same (`typed-work.ts`), but closing it asks nothing. */
  readonly dirty = input<boolean | undefined>(undefined);
  readonly saveLabel = input('حفظ');
  readonly testId = input<string | null>(null);
  /** The current step (0-based); two-way so a host can open on a given step. */
  readonly step = model(0);

  readonly saved = output<void>();
  readonly closed = output<void>();

  /** BRD: the steps in the side window (`AMS_WINDOW_PLACEMENT`). */
  protected readonly side = inject(AMS_WINDOW_PLACEMENT) === 'side';
  protected readonly titleId = `ams-wizard-title-${++wizardIds}`;
  protected readonly stepTemplates = contentChildren(AmsWizardStep);
  protected readonly stepErrors = signal<Readonly<Record<string, WizardErrors>>>({});
  protected readonly visited = signal<ReadonlySet<string>>(new Set());
  protected readonly generalError = signal<string | null>(null);
  protected readonly confirmingDiscard = signal(false);

  protected readonly current = computed(() => this.steps()[this.step()] ?? this.steps()[0]);
  protected readonly isLast = computed(() => this.step() >= this.steps().length - 1);
  protected readonly progress = computed(() => Math.round(((this.step() + 1) / Math.max(1, this.steps().length)) * 100));
  protected readonly currentTemplate = computed(() => this.stepTemplates().find((t) => t.key() === this.current()?.key)?.templateRef ?? null);

  private readonly overlay = useOverlay(() => this.open() && !this.side, 'form-wizard');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private wasOpen = false;
  private readonly renderTick = signal(0);
  private focusPending: 'first' | 'error' | null = null;

  constructor() {
    useTypedWork({ open: () => this.open() && !this.side, dirty: this.dirty, busy: this.busy });
    useFocusReturn(() => this.open() && !this.side);
    // A fresh state per opening; focus after every step change (the first field, or the first error).
    afterRenderEffect(() => {
      const isOpen = this.open();
      this.step();
      this.renderTick();
      untracked(() => {
        if (isOpen && !this.wasOpen) {
          this.stepErrors.set({});
          this.visited.set(new Set());
          this.generalError.set(null);
          this.confirmingDiscard.set(false);
          this.focusPending = 'first';
        }
        // A host that closes the wizard through its `open` input (not `close()`) must still get the first step next time.
        if (!isOpen && this.wasOpen) this.step.set(0);
        this.wasOpen = isOpen;
        if (!isOpen || !this.focusPending) return;
        const pane = this.host.querySelector<HTMLElement>('.ams-wizard__pane');
        if (!pane) return;
        const target =
          this.focusPending === 'error'
            ? pane.querySelector<HTMLElement>('[aria-invalid="true"], .ams-fgroup--invalid input, .ams-fgroup--invalid select')
            : pane.querySelector<HTMLElement>('input:not([type=hidden]):not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled])');
        this.focusPending = null;
        const first = target ?? pane.querySelector<HTMLElement>('h3');
        // `cdkTrapFocusAutoCapture` also focuses on open: point it at the same element.
        this.host.querySelectorAll('[cdkFocusInitial]').forEach((el) => el.removeAttribute('cdkFocusInitial'));
        first?.setAttribute('cdkFocusInitial', '');
        first?.focus();
      });
    });
  }

  /** The error under a field (the host binds it to `ams-field [error]`). */
  error(field: string): string | null {
    const key = this.current()?.key;
    return key ? (this.stepErrors()[key]?.[field] ?? null) : null;
  }

  protected stateOf(s: WizardStep, index: number): StepState {
    if (s.review) return 'review';
    const errs = this.stepErrors()[s.key];
    if (errs && Object.keys(errs).length) return 'invalid';
    if (this.visited().has(s.key) && index !== this.step()) return 'done';
    return s.optional ? 'optional' : 'required';
  }

  protected stateLabel(state: StepState): string {
    return STATE_LABEL[state];
  }

  /** Checks one step; records (or clears) its errors. */
  private check(index: number): boolean {
    const s = this.steps()[index];
    if (!s || s.review) return true;
    const errs = this.validate()(s.key);
    this.stepErrors.update((all) => ({ ...all, [s.key]: errs }));
    return Object.keys(errs).length === 0;
  }

  private goTo(index: number, focus: 'first' | 'error' = 'first'): void {
    const leaving = this.current()?.key;
    if (leaving) this.visited.update((v) => new Set(v).add(leaving));
    this.focusPending = focus;
    this.step.set(index);
    this.renderTick.update((n) => n + 1);
  }

  protected next(): void {
    if (this.busy()) return;
    if (!this.check(this.step())) {
      this.focusPending = 'error';
      this.renderTick.update((n) => n + 1); // after the errors render, focus the first one
      return;
    }
    this.goTo(Math.min(this.step() + 1, this.steps().length - 1));
  }

  protected back(): void {
    if (this.step() > 0) this.goTo(this.step() - 1);
  }

  /** A click on a step in the list (see the class doc for the rules). */
  protected jump(index: number): void {
    if (this.busy() || index === this.step()) return;
    if (index < this.step() || this.mode() === 'edit') {
      this.goTo(index);
      return;
    }
    for (let i = this.step(); i < index; i++) {
      if (!this.check(i)) {
        this.goTo(i, 'error');
        return;
      }
    }
    this.goTo(index);
  }

  /** «حفظ» / «حفظ الآن»: every non-review step must check clean; else jump to the first one with errors. */
  protected save(): void {
    if (this.busy()) return;
    this.generalError.set(null);
    let firstBad = -1;
    this.steps().forEach((_, i) => {
      if (!this.check(i) && firstBad < 0) firstBad = i;
    });
    if (firstBad >= 0) {
      this.goTo(firstBad, 'error');
      return;
    }
    this.saved.emit();
  }

  /** M7: a failed save's ProblemDetails → the mapped step and field, the server's Arabic text shown there. */
  applyServerError(problem: WizardProblem | null | undefined, fallback = 'تعذّر الحفظ.'): void {
    const map = this.errorMap();
    const code = problem?.title ?? '';
    const detail = problem?.detail ?? fallback;
    const fieldErrors = problem?.errors ?? {};
    const target = map[code] ?? Object.keys(fieldErrors).map((k) => map[k] ?? map[k.charAt(0).toLowerCase() + k.slice(1)]).find(Boolean);
    if (!target) {
      this.generalError.set(detail);
      return;
    }
    const index = Math.max(0, this.steps().findIndex((s) => s.key === target.step));
    const message = map[code] ? detail : (Object.values(fieldErrors)[0]?.[0] ?? detail);
    this.stepErrors.update((all) => ({ ...all, [target.step]: { ...(all[target.step] ?? {}), [target.field ?? '_']: message } }));
    if (!target.field) this.generalError.set(message);
    this.goTo(index, 'error');
  }

  protected requestClose(): void {
    if (this.busy()) return;
    if (this.dirty() && !this.confirmingDiscard()) {
      this.confirmingDiscard.set(true);
      return;
    }
    this.close();
  }

  /** The side window's ✕, Escape or scrim: waits while «تجاهل التغييرات؟» is asked. */
  protected onSideClose(): void {
    if (!this.confirmingDiscard()) this.requestClose();
  }

  protected onEscape(event: Event): void {
    if (!this.overlay.isTop()) return;
    event.stopPropagation();
    event.preventDefault();
    if (this.confirmingDiscard()) this.confirmingDiscard.set(false);
    else this.requestClose();
  }


  protected keepEditing(): void {
    this.confirmingDiscard.set(false);
  }

  close(): void {
    this.confirmingDiscard.set(false);
    this.open.set(false);
    this.step.set(0);
    this.closed.emit();
  }
}
