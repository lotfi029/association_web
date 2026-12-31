import { vi } from 'vitest';

/** The key of the server in the specs, and what a browser that made its address with it says it is (base64url and its bytes). */
export const PUSH_KEY = 'BAECAw';
const KEY_BYTES = [4, 1, 2, 3];

/** The parts of a browser that web push uses, faked at its edge: the question to the person, the script, and the address that the push
 * server gives. `calls` is what the app asked of it, in order. Put back with `vi.unstubAllGlobals()` and `restore()`. */
export function pushBrowser({ permission = 'default' as NotificationPermission, answers = 'granted' as NotificationPermission } = {}) {
  const calls: string[] = [];
  const state = {
    permission,
    /** What the person answers when they are asked. */
    answers,
    /** The address it has now; null: none yet. */
    address: null as string | null,
    /** The address it gives next. */
    next: 'https://fcm.googleapis.com/fcm/send/one',
    keyBytes: KEY_BYTES,
    /** The push server cannot be reached. */
    broken: false,
  };
  const subscription = () => ({
    options: { applicationServerKey: new Uint8Array(state.keyBytes).buffer },
    toJSON: () => ({ endpoint: state.address, expirationTime: null, keys: { p256dh: 'cDI1NmRo', auth: 'YXV0aA' } }),
    unsubscribe: async () => {
      calls.push('unsubscribe');
      state.address = null;
      return true;
    },
  });
  const pushManager = {
    getSubscription: async () => (state.address ? subscription() : null),
    subscribe: async (options: { userVisibleOnly: boolean; applicationServerKey: string }) => {
      calls.push(`subscribe ${options.applicationServerKey} ${options.userVisibleOnly}`);
      if (state.broken) throw new DOMException('Registration failed', 'AbortError');
      state.address = state.next;
      state.keyBytes = KEY_BYTES;
      return subscription();
    },
  };
  const registration = { pushManager };
  const serviceWorker = Object.assign(new EventTarget(), {
    ready: Promise.resolve(registration),
    getRegistration: async () => registration,
    register: async (url: string) => {
      calls.push(`script ${url}`);
      return registration;
    },
  });
  vi.stubGlobal('Notification', {
    get permission() {
      return state.permission;
    },
    requestPermission: async () => {
      calls.push('ask');
      return (state.permission = state.answers);
    },
  });
  vi.stubGlobal('PushManager', class {});
  Object.defineProperty(navigator, 'serviceWorker', { value: serviceWorker, configurable: true });
  /** What the script tells the open page (`public/push-sw.js`): a push was pressed. */
  const tell = (data: unknown) => serviceWorker.dispatchEvent(new MessageEvent('message', { data }));
  return { state, calls, tell, restore: () => Reflect.deleteProperty(navigator, 'serviceWorker') };
}
