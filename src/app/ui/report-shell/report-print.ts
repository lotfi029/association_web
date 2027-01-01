import { InjectionToken } from '@angular/core';
import type { PrintReport } from '@util/printed-report';

/** «طباعة» of a report on an iPhone or an iPad (association_docs#260). `ui` can't reach the API, so the app provides it (`app.config.ts` →
 * `data/exports/report-print.ts`). */
export const AMS_PRINT_REPORT = new InjectionToken<PrintReport>('AMS_PRINT_REPORT', {
  providedIn: 'root',
  factory: () => () => Promise.resolve('تعذّرت الطباعة.'),
});
