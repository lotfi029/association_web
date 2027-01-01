// Web push in the browser proofs (association_docs#307). No maker's push server can be reached from a test stack, so Chromium cannot make an
// address itself (`PushManager.subscribe` fails with AbortError): the page is given one of the stack's false push server, with keys that this
// proof holds. All the rest is real: the permission, the script, the API's encrypted message, and Chromium's own delivery to the script
// (DevTools, `ServiceWorker.deliverPushMessage`) of what the false server received. It needs the whole Chromium, `launch({ whole: true })`:
// the headless shell never allows notifications.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_DIR } from './api.mjs';
import { readUntil, WEB_URL } from './login.mjs';

const { newDevice, received } = await import(pathToFileURL(join(API_DIR, 'scripts', 'kproof', 'proofs', 'pushlib.mjs')).href);

/** Makes this session's browser one that can have pushes, and whose person allows them. From the next page that opens. */
export async function pushDevice({ context, page }) {
  const device = newDevice();
  const { endpoint, p256dh, auth } = device.subscription();
  if (await page.evaluate(() => Notification.permission) === 'denied') throw new Error('this browser denies every notification: launch({ whole: true }), and AMS_CHROMIUM_PATH not the headless shell');
  await context.grantPermissions(['notifications'], { origin: WEB_URL });
  await context.addInitScript((subscription) => {
    const HAS = 'kproof.push.address';
    const made = { options: {}, toJSON: () => subscription, unsubscribe: async () => (localStorage.removeItem(HAS), true) };
    PushManager.prototype.getSubscription = async () => (localStorage.getItem(HAS) ? made : null);
    PushManager.prototype.subscribe = async (options) => {
      localStorage.setItem(HAS, options.applicationServerKey);
      return made;
    };
  }, { endpoint, expirationTime: null, keys: { p256dh, auth } });

  const cdp = await context.newCDPSession(page);
  let registrationId;
  cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
    registrationId = registrations.find((r) => !r.isDeleted && r.scopeURL.startsWith(WEB_URL))?.registrationId ?? registrationId;
  });
  await cdp.send('ServiceWorker.enable');

  /** The script, running: it is stopped by Chromium when it has nothing to do. */
  const script = async () => context.serviceWorkers().at(-1) ?? context.waitForEvent('serviceworker', { timeout: 10000 });
  return {
    /** The key that the app made its address with; null: none yet. */
    key: () => page.evaluate(() => localStorage.getItem('kproof.push.address')),
    /** The messages the false server has for this device, each as the browser decrypts it, once there are `count`. */
    messages: async (count) => (await readUntil(() => received(device), (all) => all.length >= count, 30000)).map((r) => r.text),
    /** Chromium gives the script one message, as it would when it comes from its maker. */
    deliver: async (text) => {
      if (!(await readUntil(() => registrationId))) throw new Error('the script is not registered');
      await cdp.send('ServiceWorker.deliverPushMessage', { origin: WEB_URL, registrationId, data: text });
      // Chromium answers before the script has it, and a list of what is shown that is read in that moment takes the new one away.
      await page.waitForTimeout(300);
    },
    /** What goes wrong in the script while `run` runs. */
    errors: async (run) => {
      const seen = [];
      const note = ({ errorMessage }) => seen.push(errorMessage.errorMessage);
      cdp.on('ServiceWorker.workerErrorReported', note);
      await run();
      cdp.off('ServiceWorker.workerErrorReported', note);
      return seen;
    },
    /** A push with no message in it. */
    deliverEmpty: () => cdp.send('ServiceWorker.deliverPushMessage', { origin: WEB_URL, registrationId, data: '' }).then(() => page.waitForTimeout(300)),
    /** What the device shows now. */
    shown: () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, tag: n.tag }))),
    /** A press on what is shown. The event is the proof's own, and Chromium moves a window only for a person's: what the script asks of it
     * is written down instead: «focus <address>» or «open <address>». */
    click: async () =>
      (await script()).evaluate(async () => {
        const asked = [];
        self.WindowClient.prototype.focus = async function () {
          asked.push(`focus ${new URL(this.url).pathname}`);
          return this;
        };
        self.clients.openWindow = async (url) => {
          asked.push(`open ${url}`);
          return null;
        };
        const [notification] = await self.registration.getNotifications();
        self.dispatchEvent(new NotificationEvent('notificationclick', { notification }));
        await new Promise((done) => setTimeout(done, 500));
        return asked;
      }),
  };
}
