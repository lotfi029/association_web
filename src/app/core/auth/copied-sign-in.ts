import { inHomeScreenApp } from '@util/apple-device';
import { readJson, writeJson } from '@util/safe-storage';

/** Kept by the app on the home screen alone, once somebody signed in there. */
const SIGNED_IN_KEY = 'ams.home-screen.signed-in';

/**
 * Safari copies its cookies when the app is put on the home screen of an iPhone or an iPad, the one of the sign-in with them. A cookie is
 * good for one renewal: used by both, the second looks like theft to the API, and the person is signed out everywhere. So the app on the
 * home screen never sends the copied one to `/refresh` or `/logout`: it shows the sign-in page until somebody signs in there, however often
 * it is opened before that. Signing in puts a cookie of its own in the place of the copy; the session in Safari goes on.
 * Where nothing can be kept, it asks for the sign-in at each opening.
 */
export const signInMayBeCopied = (): boolean => inHomeScreenApp() && readJson<unknown>(SIGNED_IN_KEY, false) !== true;

/** The cookie is this app's own from here on. */
export function signInIsOwn(): void {
  if (inHomeScreenApp()) writeJson(SIGNED_IN_KEY, true);
}
