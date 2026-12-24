import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, input, signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { type OrganizationLetterhead, OrganizationLetterheadStore } from '@data/reference/organization-letterhead.store';
import { AmsField } from '@ui/field/field';
import { AmsSettingsCard } from '@ui/settings-card/settings-card';
import { draftOver } from '@util/draft-over';

/** The API's limit for one line, counted after trimming. */
const MAX_LINE = 150;

const LINES = [
  { key: 'signInLine1', label: 'السطر الأول' },
  { key: 'signInLine2', label: 'السطر الثاني' },
] as const;
type LineKey = (typeof LINES)[number]['key'];

/**
 * «نص صفحة الدخول»: the two lines about the association that the sign-in panel shows, saved by their own button. The card
 * keeps only what was typed in it; its page asks `changed` and `saving` before it is left.
 */
@Component({
  selector: 'app-sign-in-text-card',
  imports: [AmsField, AmsSettingsCard],
  template: `
    <ams-settings-card
      data-testid="sign-in-text"
      heading="نص صفحة الدخول"
      hint="سطران عن الجمعية يظهران في صفحة الدخول مع العنوان والهاتف ورقم الإشهار. ما تتركه فارغًا لا يظهر."
      saveLabel="حفظ النص"
      [canEdit]="canEdit()"
      [changed]="changed()"
      [saving]="saving()"
      [error]="refusal()"
      (saved)="save()"
    >
      @for (line of lines; track line.key) {
        <ams-field
          [label]="line.label"
          placeholder="اختياري"
          [disabled]="!canEdit() || saving()"
          [error]="tooLong().includes(line.key) ? 'السطر 150 حرفًا على الأكثر.' : null"
          [value]="valueOf(line.key)"
          (valueChange)="set(line.key, $event)"
        />
      }
    </ams-settings-card>
  `,
})
export class SignInTextCard {
  private readonly store = inject(OrganizationLetterheadStore);
  private readonly errorDisplay = inject(ErrorDisplayService);

  readonly canEdit = input.required<boolean>();

  protected readonly lines = LINES;
  private readonly edit = draftOver<Pick<OrganizationLetterhead, LineKey>>(() => this.store.value());
  readonly saving = signal(false);
  readonly changed = this.edit.changed;
  protected readonly refusal = signal('');
  /** The lines the last save found too long, until they are edited. */
  protected readonly tooLong = signal<readonly LineKey[]>([]);

  protected valueOf(key: LineKey): string {
    return this.edit.form()?.[key] ?? '';
  }

  protected set(key: LineKey, value: string): void {
    this.edit.set(key, value);
    this.refusal.set('');
    this.tooLong.update((keys) => keys.filter((k) => k !== key));
  }

  protected async save(): Promise<void> {
    this.tooLong.set(LINES.map((l) => l.key).filter((key) => this.valueOf(key).trim().length > MAX_LINE));
    if (this.tooLong().length) return;
    this.refusal.set('');
    this.saving.set(true);
    try {
      await this.store.saveSignInText(this.valueOf('signInLine1').trim() || null, this.valueOf('signInLine2').trim() || null);
      this.edit.clear();
    } catch (err) {
      this.refusal.set(this.errorDisplay.refusalFor(err as HttpErrorResponse));
    } finally {
      this.saving.set(false);
    }
  }
}
