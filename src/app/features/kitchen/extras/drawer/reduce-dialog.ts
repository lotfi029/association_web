import { HttpErrorResponse } from '@angular/common/http';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { Component, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { ProductionExtrasApiService } from '@data/kitchen/production-extras-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { kitchenExtraErrorMessage, reduceRangeText } from '../kitchen-extra-errors';

export interface ReduceBounds {
  readonly minimum: number;
  readonly maximum: number;
  readonly step: number;
}

/** W10/K2: the client's range — the minimum from the detail's `reduceMinimum`, the maximum one step below the current
 * quantity (a reduce must lower it). After a cancelled purchase the server may cap lower; its 409 says so. */
export function reduceBounds(quantity: number, reduceMinimum: number, allowsFractions: boolean): ReduceBounds {
  const step = allowsFractions ? 0.001 : 1;
  const maximum = Math.round((quantity - step) * 1000) / 1000;
  return { minimum: reduceMinimum, maximum, step };
}

/** null when `q` may be sent; else the Arabic text, «بين X و Y» for the range. */
export function reduceQuantityError(q: number | null, bounds: ReduceBounds): string | null {
  if (q == null) return null;
  if (bounds.step === 1 && !Number.isInteger(q)) return 'وحدة هذه المادة لا تقبل الكسور — أدخل عددًا صحيحًا.';
  if (q < bounds.minimum || q > bounds.maximum) return `يجب أن تكون الكمية الجديدة ${reduceRangeText(bounds)}.`;
  return null;
}

let reduceDialogIds = 0;

/**
 * KXW-3 (W10, K2) — «تخفيض الكمية» of an approved extra. The client range comes from the detail (`reduceMinimum`, and
 * one step below the quantity) and is checked before any request; a 409 `Extra.ReduceInvalid` shows the server's own
 * `detail` as it is (the post-cancel cap) — its numbers are parsed only when there is no detail. CR-WEB overlay rules:
 * a named modal, focus trapped and returned, Escape on top only.
 */
@Component({
  selector: 'app-kit-extra-reduce-dialog',
  imports: [CdkTrapFocus, AmsButton, AmsField],
  template: `
    @if (open()) {
      <div class="ams-scrim" role="dialog" aria-modal="true" [attr.aria-labelledby]="titleId" (keydown.escape)="onEscape($event)" data-testid="extra-reduce-dialog">
        <div class="dlg" cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
          <h2 [id]="titleId">تخفيض الكمية</h2>
          <p class="desc">
            الكمية الحالية <b dir="ltr">{{ number(quantity()) }}</b> — الحد الأدنى <b dir="ltr" data-testid="extra-reduce-min">{{ number(bounds().minimum) }}</b>
            (ما صُرف + ما في المطبخ)، والحد الأقصى <b dir="ltr">{{ number(bounds().maximum) }}</b>.
          </p>
          <ams-field label="الكمية الجديدة" kind="number" data-testid="extra-reduce-quantity" [step]="bounds().step" [minValue]="0" [value]="value()" (valueChange)="value.set($any($event))" />
          @if (clientError(); as e) {
            <p class="err" data-testid="extra-reduce-client-error">{{ e }}</p>
          }
          <ams-field label="سبب التخفيض" kind="textarea" data-testid="extra-reduce-note" [value]="note()" (valueChange)="note.set($any($event) ?? '')" />
          @if (serverError(); as e) {
            <p class="err" data-testid="extra-reduce-error">{{ e }}</p>
          }
          <div class="actions">
            <ams-button variant="secondary" (click)="dismiss()">إلغاء</ams-button>
            <ams-button variant="primary" data-testid="extra-reduce-submit" [disabled]="saving() || value() === null || !!clientError() || !note().trim()" (click)="submit()">تخفيض</ams-button>
          </div>
        </div>
      </div>
    }
  `,
  styleUrl: './reduce-dialog.scss',
  host: { style: 'display: contents' },
})
export class KitExtraReduceDialog {
  private readonly api = inject(ProductionExtrasApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly number = number;

  readonly open = model(false);
  readonly extraId = input<string | null>(null);
  readonly quantity = input(0);
  readonly bounds = input<ReduceBounds>({ minimum: 0, maximum: 0, step: 1 });
  readonly reduced = output<void>();

  protected readonly titleId = `kit-extra-reduce-title-${++reduceDialogIds}`;
  private readonly overlay = useOverlay(() => this.open(), 'reduce-dialog');
  protected readonly value = signal<number | null>(null);
  protected readonly note = signal('');
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly clientError = () => reduceQuantityError(this.value(), this.bounds());

  constructor() {
    useFocusReturn(() => this.open());
    effect(() => {
      if (this.open())
        untracked(() => {
          this.value.set(null);
          this.note.set('');
          this.serverError.set(null);
        });
    });
  }

  protected async submit(): Promise<void> {
    const id = this.extraId();
    const q = this.value();
    if (!id || q === null || this.clientError() || !this.note().trim()) return;
    this.saving.set(true);
    this.serverError.set(null);
    try {
      await firstValueFrom(this.api.reduce(id, q, this.note().trim()));
      this.open.set(false);
      this.reduced.emit();
    } catch (error: unknown) {
      // K2: the server's own detail first (it names the real cap); the parsed range only when there is none.
      const detail = error instanceof HttpErrorResponse && typeof error.error?.detail === 'string' ? (error.error.detail as string) : null;
      this.serverError.set(detail ?? kitchenExtraErrorMessage(error, this.errorDisplay));
    } finally {
      this.saving.set(false);
    }
  }

  protected onEscape(event: Event): void {
    event.stopPropagation();
    event.preventDefault();
    if (this.overlay.isTop()) this.dismiss();
  }

  protected dismiss(): void {
    this.open.set(false);
  }
}
