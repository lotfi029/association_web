import { HttpErrorResponse } from '@angular/common/http';

/** No answer came from the API itself (the connection was lost, or a proxy gave up waiting): what was sent may have been done. */
export const noAnswer = (e: unknown): boolean => e instanceof HttpErrorResponse && (e.status === 0 || e.status >= 502);

export const NO_ANSWER = 'انقطع الاتصال قبل وصول الرد';

/** What a create window says then, so nobody makes a second record by sending again: `record` is a masculine name («البند»),
 * `list` is where to look for it («قائمة البنود»). The window's page reads that list again. */
export const mayBeMade = (record: string, list: string): string => `${NO_ANSWER}، وقد يكون ${record} أُنشئ. راجع ${list} قبل المحاولة مرة أخرى.`;

/** The same for a step of a record that is already there: `done` is what may have happened («الصرف تم»). */
export const mayBeDone = (done: string): string => `${NO_ANSWER}، وقد يكون ${done}. راجع حالته قبل المحاولة مرة أخرى.`;

/** Said instead of the two above where the request carries its one-time number (`RequestKey`), while the window that holds it
 * is open: the same press never does it twice. */
export const SAFE_TO_REPEAT = `${NO_ANSWER}. أعد المحاولة، ولن يتكرر الطلب.`;

/** The same where the sentence may stand beside the button of another step: `button` is the words of its own («شراء المواد»). */
export const safeToRepeat = (button: string): string => `${button}: ${SAFE_TO_REPEAT}`;

/** Takes the place of `SAFE_TO_REPEAT` once the step is seen to be done: the next press would be a new one. */
export const wasDone = (done: string): string => `${NO_ANSWER}، ثم تبيّن أن ${done}. لا حاجة إلى إعادة المحاولة.`;
