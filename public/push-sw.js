// The browser's own small script for web push (association_docs#307): it shows a push, and answers a press on it. It keeps no copy of the app,
// has no `fetch` handler and calls no API. The page registers it when the person presses «تفعيل» (src/app/core/notifications/push-device.ts).
// The message is that of the API's `PushSending`: { title, tag, notificationId }; `notificationId` is null for one that is about no single
// notification.

// Nothing is kept from the version before, so a new one takes its place at once.
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('push', (event) => {
  // The API always sends a message; with none there is nothing to say.
  if (!event.data) return;
  const { title, tag, notificationId } = event.data.json();
  // The same `tag` again takes the place of the first: one sent twice shows once.
  event.waitUntil(self.registration.showNotification(title, { tag, data: { notificationId }, icon: '/brand/icon-192.png', lang: 'ar', dir: 'rtl' }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(showApp(event.notification.data?.notificationId ?? 'list'));
});

/** The window of the app that was used last comes forward, and is told what to open; with none open, the app opens on it. The page reads both
 * in src/app/core/notifications/push-click.ts, and there it is asked first about anything unsaved. */
async function showApp(notification) {
  const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (!open) return self.clients.openWindow(`/home?notification=${encodeURIComponent(notification)}`);
  open.postMessage({ notification });
  return open.focus();
}
