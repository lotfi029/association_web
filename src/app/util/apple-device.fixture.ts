import { vi } from 'vitest';

const SAFARI = 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const DEVICES = {
  iPhone: { userAgent: `Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) ${SAFARI}`, maxTouchPoints: 5 },
  iPad: { userAgent: `Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) ${SAFARI}`, maxTouchPoints: 5 },
  /** An iPad says that it is a Mac, unless the person asked for the sites of a phone. */
  'iPad as a Mac': { userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI}`, maxTouchPoints: 5 },
  Mac: { userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI}`, maxTouchPoints: 0 },
  Android: { userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36', maxTouchPoints: 5 },
} as const;
export type FakeDevice = keyof typeof DEVICES;

/** Each device of `Paper.print`, and whether it was opened from the home screen: those that get a PDF, and those whose browser prints. */
export const GETS_A_PDF: readonly (readonly [FakeDevice, boolean])[] = [['iPhone', false], ['iPhone', true], ['iPad as a Mac', false]];
export const PRINTS_ITSELF: readonly (readonly [FakeDevice, boolean])[] = [['Mac', false], ['Android', false], ['Android', true]];

/** What a browser says of the device it runs on, faked at its edge: which one it is, and whether the app was opened from its home screen.
 * Put back with `vi.unstubAllGlobals()` and `restore()`. */
export function onDevice(device: FakeDevice, { fromHomeScreen = false } = {}): { restore(): void } {
  const says: Record<string, unknown> = { ...DEVICES[device] };
  for (const [name, value] of Object.entries(says)) Object.defineProperty(navigator, name, { value, configurable: true });
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: fromHomeScreen && media === '(display-mode: standalone)', media, addEventListener: () => undefined, removeEventListener: () => undefined,
  }));
  return { restore: () => Object.keys(says).forEach((name) => Reflect.deleteProperty(navigator, name)) };
}
