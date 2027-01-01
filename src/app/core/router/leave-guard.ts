import type { CanDeactivateFn } from '@angular/router';

/** A page that may hold something typed and not saved. */
export interface AsksBeforeLeaving {
  /** True to leave, false while something is saved (asked again, it may say yes), or a promise while the page asks. */
  mayLeave(): boolean | Promise<boolean>;
}

/** The question of a page before it is left, for a way out that is no navigation yet («تسجيل الخروج»). A page that has none, or
 * nothing unsaved, is left at once. */
export const mayLeavePage = (page: unknown): boolean | Promise<boolean> => (page as Partial<AsksBeforeLeaving> | null)?.mayLeave?.() ?? true;

const given = new WeakSet<object>();
/** The page was asked, and may be left: `leave` does not ask it again. A way out that fails leaves the page as it was, to be asked. */
export async function leaveUnasked<T>(page: object | null, leave: () => Promise<T>): Promise<T> {
  if (page) given.add(page);
  try {
    return await leave();
  } finally {
    if (page) given.delete(page);
  }
}

/** The session is over or stopped: nothing typed can be saved any more, and no question may keep the page open. */
const SESSION_PAGES = /^\/(login|change-password)(?![\w-])/;

/**
 * `canDeactivate: [leaveGuard]`: every way out inside the app (the menu, the phone's module bar, a link, the browser's
 * Back) asks the page first. The way out waits for the answer, so «leave» goes where the user was going. Closing the tab
 * or a reload is the browser's own and is not covered.
 */
export const leaveGuard: CanDeactivateFn<AsksBeforeLeaving> = (page, _route, _state, next) => SESSION_PAGES.test(next.url) || given.has(page) || page.mayLeave();
