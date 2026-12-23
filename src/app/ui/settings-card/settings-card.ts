import { Component, input, output } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';

/**
 * DS (association_docs#60): one group of settings with one save button. The button names what it saves, and works only when
 * something changed. The page keeps the values and does the saving; the default slot holds the fields.
 */
@Component({
  selector: 'ams-settings-card',
  imports: [AmsButton, AmsCard],
  template: `
    <ams-card [heading]="heading()" [subheading]="hint()">
      <div class="ams-set__fields"><ng-content /></div>
      @if (canEdit()) {
        <div class="ams-set__foot">
          <ams-button variant="primary" [disabled]="!changed() || saving()" (click)="save()" data-testid="settings-save">
            {{ saving() ? 'جارٍ الحفظ…' : saveLabel() }}
          </ams-button>
          @if (error()) {
            <p class="ams-set__error" role="alert">{{ error() }}</p>
          } @else if (changed() && !saving()) {
            <p>لم تُحفظ التغييرات بعد.</p>
          }
        </div>
      }
    </ams-card>
  `,
  styleUrl: './settings-card.scss',
})
export class AmsSettingsCard {
  readonly heading = input.required<string>();
  /** What the settings change, in one line. */
  readonly hint = input('');
  /** Names the group: «حفظ بيانات الجمعية». */
  readonly saveLabel = input.required<string>();
  /** False hides the button for a user who may only read; the page also disables the fields. */
  readonly canEdit = input(true);
  readonly changed = input(false);
  readonly saving = input(false);
  /** The server's sentence when the save is refused. */
  readonly error = input('');

  readonly saved = output<void>();

  /** The click bubbles from the button's host, so a disabled button is checked here too. */
  protected save(): void {
    if (this.changed() && !this.saving()) this.saved.emit();
  }
}
