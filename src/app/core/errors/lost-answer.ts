import { HttpErrorResponse } from '@angular/common/http';

/** No answer came from the API itself (the connection was lost, or a proxy gave up waiting): what was sent may have been done. */
export const noAnswer = (e: unknown): boolean => e instanceof HttpErrorResponse && (e.status === 0 || e.status >= 502);

export const NO_ANSWER = 'انقطع الاتصال قبل وصول الرد';

/** What a create window says then, so nobody makes a second record by sending again: `record` is a masculine name («البند»),
 * `list` is where to look for it («قائمة البنود»). The window's page reads that list again. */
export const mayBeMade = (record: string, list: string): string => `${NO_ANSWER}، وقد يكون ${record} أُنشئ. راجع ${list} قبل المحاولة مرة أخرى.`;

/** The same for a step of a record that is already there: `done` is what may have happened («الصرف تم»). */
export const mayBeDone = (done: string): string => `${NO_ANSWER}، وقد يكون ${done}. راجع حالته قبل المحاولة مرة أخرى.`;
