import { InjectionToken } from '@angular/core';

/** Where a form, a confirmation or a reason opens: the side window (`ams-drawer`) or a centred dialog. */
export type WindowPlacement = 'centre' | 'side';

/**
 * BRD (Beneficiaries redesign, 2026-12-23): the placement of every `ams-dialog`, `ams-quick-create`, `ams-form-wizard`,
 * `ams-confirm-dialog` and `ams-reason-dialog` under a route. A page group moves to side windows by providing `'side'`
 * on its routes (`app.pages.ts`); its windows need no change. Everything else stays centred.
 */
export const AMS_WINDOW_PLACEMENT = new InjectionToken<WindowPlacement>('AMS_WINDOW_PLACEMENT', { factory: () => 'centre' });
