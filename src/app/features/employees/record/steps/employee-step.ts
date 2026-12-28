import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, DestroyRef, Directive, ElementRef, inject, input, output, signal, type Signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import type { EmployeeDetail } from '../../models/employee.model';

/**
 * One edit inside an employee's window (association_docs#175). The step holds its fields and its call; `EmployeeRecord`
 * draws the header with «رجوع» and the foot with the button and the refusal, so every step looks and leaves the same way.
 * A refusal keeps the step open with what was typed.
 */
// Typing again takes the old refusal away.
@Directive({ host: { '(input)': 'error.set(null)' } })
export abstract class EmployeeStep {
  readonly person = input.required<EmployeeDetail>();
  /** Saved: what to say. The record then goes back to the file and reads it again. */
  readonly saved = output<string>();
  /** A step of several calls has saved something and stays open: the list is read again now, the file once the step is left. */
  readonly changed = output<void>();

  abstract readonly saveLabel: Signal<string>;
  readonly danger: Signal<boolean> = signal(false);
  /** Another title than the step's own, once something was done. */
  readonly title: Signal<string | null> = signal(null);
  /** Another word than «رجوع» for leaving, once something was done. */
  readonly leaveLabel: Signal<string | null> = signal(null);
  /** Nothing is left to save: what the step says stays until the reader presses «تم». */
  readonly finished: Signal<boolean> = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  abstract save(): void;

  private readonly errorDisplay = inject(ErrorDisplayService);
  protected gone = false;

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    inject(DestroyRef).onDestroy(() => (this.gone = true));
    // The first field takes the focus, also from the focus trap of a window that opens with the step.
    afterNextRender(() => {
      const first = host.querySelector<HTMLElement>('input:not([disabled]), select, textarea');
      first?.setAttribute('cdkFocusInitial', '');
      first?.focus();
    });
  }

  protected refusal(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(e) : 'حدث خطأ.';
  }

  protected async send(call: Observable<unknown>, done: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(call);
    } catch (e: unknown) {
      this.error.set(this.refusal(e));
      return;
    } finally {
      this.busy.set(false);
    }
    if (!this.gone) this.saved.emit(done);
  }
}
