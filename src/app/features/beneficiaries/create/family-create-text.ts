import type { CreatedFamily } from './family-create-store';

/** What the toast says after a save: a part that could not be stored is named, so it can be added from the file. */
export function createdText(made: CreatedFamily): { readonly text: string; readonly tone: 'success' | 'info' } {
  return made.missed.length
    ? { text: `سُجلت الأسرة، لكن لم يُحفظ: ${made.missed.join('، ')}. أضفه من ملفها.`, tone: 'info' }
    : { text: 'سُجلت الأسرة', tone: 'success' };
}

/** After a refused save: the first message comes into view and its field takes the focus. */
export function focusFirstError(host: HTMLElement): void {
  setTimeout(() => {
    const message = host.querySelector<HTMLElement>('.ams-fgroup__error, .inline-error');
    if (!message) return;
    message.scrollIntoView?.({ block: 'center' });
    message.parentElement?.querySelector<HTMLElement>('input:not([type=hidden]):not([disabled]), select, textarea')?.focus({ preventScroll: true });
  });
}
