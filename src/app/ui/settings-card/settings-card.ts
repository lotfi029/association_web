import { Component, effect, input, output, signal, untracked } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';

/** How long «تم الحفظ» stays. */
const DONE_MS = 4000;

/**
 * DS (association_docs#60): one group of settings with one save button. The button names what it saves, and works only when
 * something changed. The page keeps the values and does the saving; the default slot holds the fields. When a save ends
 * (`saving` goes back to false) with no `error`, the card says «تم الحفظ» for a few seconds.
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
          <!-- Always there, so a screen reader hears the words when they come. -->
          <p class="ams-set__done" role="status" data-testid="settings-saved">{{ done() ? 'تم الحفظ' : '' }}</p>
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

  protected readonly done = signal(false);
  private wasSaving = false;

  constructor() {
    effect((onCleanup) => {
      const [saving, changed, error] = [this.saving(), this.changed(), this.error()];
      const ended = this.wasSaving && !saving;
      this.wasSaving = saving;
      const done = !saving && !changed && !error && (ended || untracked(this.done));
      this.done.set(done);
      if (!done) return;
      const timer = setTimeout(() => this.done.set(false), DONE_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }

  /** The click bubbles from the button's host, so a disabled button is checked here too. */
  protected save(): void {
    if (this.changed() && !this.saving()) this.saved.emit();
  }
}
