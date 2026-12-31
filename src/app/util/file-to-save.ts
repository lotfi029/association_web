import { signal } from '@angular/core';

/**
 * The file that waits for «حفظ الملف» in the app on the home screen of an iPhone (association_docs#312). Such an app may lose a file that
 * a page saves by itself, or leave the person on it with no way back; and it opens the share sheet only for a press, not for an answer of
 * the API that comes later. So `saveBlob` leaves the file here, and the app root shows it in a window with the button.
 */
export const fileToSave = signal<File | null>(null);
