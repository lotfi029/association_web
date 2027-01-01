/**
 * What the app does another way on an iPhone or an iPad (association_docs#312, #260). This is the only place that asks which device it is; the
 * specs fake what the browser says (`apple-device.fixture.ts`).
 */
const isIphone = (): boolean => /iPhone|iPod/.test(navigator.userAgent);
/** An iPad says that it is a Mac; no Mac has a touch screen. */
const isIpad = (): boolean => /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
/** Opened from the home screen: there is no browser around it. */
const isStandalone = (): boolean =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true || (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches);

/** An iPhone or an iPad, in any browser and from the home screen: there `window.print()` may do nothing. */
export const onIphoneOrIpad = (): boolean => isIphone() || isIpad();

/** The app on the home screen of an iPhone or an iPad. */
export const inHomeScreenApp = (): boolean => onIphoneOrIpad() && isStandalone();

/** A browser on an iPhone, whichever it is: there the app is not on the home screen. */
export const inIphoneBrowser = (): boolean => isIphone() && !isStandalone();

/** A second page can be opened beside this one, so that what is typed here stays. The app on the home screen has one page and no tabs: what
 * leads out of a form there is only named. */
export const hasTabs = (): boolean => !inHomeScreenApp();
