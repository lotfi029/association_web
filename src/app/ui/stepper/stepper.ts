import { Component, input } from '@angular/core';
import { AmsIcon } from '@ui/icon/icon';

export type StepState = 'done' | 'current' | 'todo';

export interface StepperStep {
  readonly label: string;
  readonly state: StepState;
}

/**
 * Design v2 stepper (DesignSystem artboard; KitPlan): 24px circles — done = --success with a check, current = --accent
 * with its number, todo = outlined — joined by 40×1 connectors. An ordered list, the current step `aria-current="step"`.
 */
@Component({
  selector: 'ams-stepper',
  imports: [AmsIcon],
  template: `
    <ol class="ams-stepper" [attr.aria-label]="label() || null">
      @for (step of steps(); track step.label; let i = $index; let last = $last) {
        <li class="ams-stepper__step" [class]="'ams-stepper__step--' + step.state" [attr.aria-current]="step.state === 'current' ? 'step' : null">
          <span class="ams-stepper__dot">
            @if (step.state === 'done') {
              <ams-icon name="check" [size]="14" />
            } @else {
              <span class="num">{{ i + 1 }}</span>
            }
          </span>
          <span class="ams-stepper__label">{{ step.label }}</span>
        </li>
        @if (!last) {
          <li class="ams-stepper__line" [class.ams-stepper__line--done]="step.state === 'done'" aria-hidden="true"></li>
        }
      }
    </ol>
  `,
  styleUrl: './stepper.scss',
  host: { style: 'display: block' },
})
export class AmsStepper {
  readonly steps = input.required<readonly StepperStep[]>();
  readonly label = input<string>('');
}
