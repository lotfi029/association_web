import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, output } from '@angular/core';
import { I18nService } from '@core/i18n/i18n.service';
import { OrganizationSignInApiService } from '@data/reference/organization-sign-in-api.service';
import { AmsBrandMark } from '@ui/brand-mark/brand-mark';
import { AmsIcon } from '@ui/icon/icon';
import { latinDigits } from '@util/date';
import { DEFAULT_PRINT_LETTERHEAD } from '@util/letterhead';
import { safeRxResource } from '@util/safe-resource';

/** The id of the frame's one message about the whole form; a field it refuses points here (`ams-field` `invalidBy`). */
export const SIGN_IN_ERROR_ID = 'sign-in-error';

const shown = (value: string | null | undefined): string => latinDigits(value ?? '').trim();

/**
 * The layout of the sign-in screens: a form beside the dark panel that says whose system this is. The panel is the one
 * exception to the light frame, and is on these screens only. Below 900px it is a short band above the form, and what the
 * association says of itself stands under the form.
 *
 * The panel's text is the public read's. Until it answers, and when it fails, the panel says the built-in name and the
 * system only: the form never waits for it and no error is shown.
 */
@Component({
  selector: 'app-sign-in-frame',
  imports: [NgTemplateOutlet, AmsBrandMark, AmsIcon],
  templateUrl: './sign-in-frame.html',
  styleUrl: './sign-in-frame.scss',
})
export class SignInFrame {
  private readonly api = inject(OrganizationSignInApiService);

  readonly heading = input.required<string>();
  readonly subheading = input.required<string>();
  /** Why the last try failed, in the server's words. */
  readonly error = input<string | null>(null);
  readonly submitted = output<void>();

  protected readonly errorId = SIGN_IN_ERROR_ID;
  protected readonly system = inject(I18nService).t('app.system');

  private readonly saved = safeRxResource({ stream: () => this.api.get() });

  /** What the panel says; a part that is not set is empty and is not drawn. */
  protected readonly panel = computed(() => {
    const saved = this.saved.value();
    return {
      name: shown(saved?.name) || DEFAULT_PRINT_LETTERHEAD.name,
      lines: [shown(saved?.line1), shown(saved?.line2)].filter(Boolean),
      address: shown(saved?.address),
      phone: shown(saved?.phone),
      registrationNo: shown(saved?.registrationNo),
    };
  });
}
