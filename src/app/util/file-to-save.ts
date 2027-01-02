import { signal } from '@angular/core';

/** A file that is ready, and what the person asked it for. */
export interface WaitingFile {
  readonly file: File;
  readonly use: 'save' | 'print';
}

/**
 * The file that waits for a press on an iPhone or an iPad, because the share sheet opens only for a press, not for an answer of the API that
 * comes later. The app root shows it in a window with the button.
 * - «حفظ الملف», in the app on the home screen only (association_docs#312): it may lose a file that a page saves by itself, or leave the
 *   person on it with no way back. `saveBlob` leaves the file here.
 * - «طباعة», also in a browser (association_docs#260): `window.print()` may do nothing there, and the sheet prints. `printBlob` leaves it here.
 */
export const fileToSave = signal<WaitingFile | null>(null);
