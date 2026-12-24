import { Component, input, output } from '@angular/core';
import { AmsBrandMark } from '@ui/brand-mark/brand-mark';
import { AmsIcon } from '@ui/icon/icon';

/** The id of the frame's one message about the whole form; a field it refuses points here (`ams-field` `invalidBy`). */
export const SIGN_IN_ERROR_ID = 'sign-in-error';

/**
 * The layout of the sign-in screens: a form beside the dark panel that says whose system this is. The panel is the one
 * exception to the light frame, and is on these screens only. Below 900px it is a short band above the form.
 */
@Component({
  selector: 'app-sign-in-frame',
  imports: [AmsBrandMark, AmsIcon],
  templateUrl: './sign-in-frame.html',
  styleUrl: './sign-in-frame.scss',
})
export class SignInFrame {
  readonly heading = input.required<string>();
  readonly subheading = input.required<string>();
  /** Why the last try failed, in the server's words. */
  readonly error = input<string | null>(null);
  readonly submitted = output<void>();

  protected readonly errorId = SIGN_IN_ERROR_ID;

  /** What the panel says. #80 feeds the association's public details here; a part that is not set is not drawn. */
  protected readonly panel = { name: 'رواد للأعمال الخيرية', system: 'نظام إدارة الجمعية' };
}
