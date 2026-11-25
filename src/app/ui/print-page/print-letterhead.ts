import { InjectionToken, Signal, signal } from '@angular/core';
import { DEFAULT_PRINT_LETTERHEAD, PrintLetterhead } from '@util/letterhead';

/**
 * LH: the letterhead `ams-print-page` prints. `ui` can't reach the API, so the app provides the saved one
 * (`app.config.ts` → `data/reference` `OrganizationLetterheadStore.print`); with no provider the defaults are printed.
 */
export const AMS_PRINT_LETTERHEAD = new InjectionToken<Signal<PrintLetterhead>>('AMS_PRINT_LETTERHEAD', {
  providedIn: 'root',
  factory: () => signal(DEFAULT_PRINT_LETTERHEAD).asReadonly(),
});
