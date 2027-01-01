// The waiting of the browser proofs (`settled`, login.mjs) against a page of its own: no app, no server of ours.
//   node --test e2e/cloud/login.test.mjs        Needs Chromium, as rules.mjs does.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { fillDate, launch, settled, watchCalls } from './login.mjs';

let server, base, browser;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** A service worker that takes the page at once and answers `/made.js` itself. */
const WORKER = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => e.request.url.endsWith('/made.js') && e.respondWith(new Response('', { headers: { 'content-type': 'text/javascript' } })));`;

before(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    await wait(Number(url.searchParams.get('takes') ?? 0));
    if (url.pathname === '/nothing') return res.writeHead(204).end();
    if (url.pathname.startsWith('/api/')) return res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    if (url.pathname.endsWith('.js')) return res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': url.searchParams.has('kept') ? 'max-age=3600' : 'no-store' }).end(url.pathname === '/sw.js' ? WORKER : '');
    return res.writeHead(200, { 'content-type': 'text/html' }).end('<p>page</p>');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await launch();
});
after(async () => {
  await browser?.close();
  server?.closeAllConnections();
  server?.close();
});

/** A page that `settled` can wait for, already on `/a`. */
async function opened() {
  const page = await browser.newPage();
  watchCalls(page);
  await page.goto(`${base}/a`);
  return page;
}
/** The page itself sends a call, `after` ms from now. */
const sends = (page, path, afterMs = 0) => page.evaluate(([p, ms]) => void setTimeout(() => fetch(p), ms), [path, afterMs]);

test('a call the old page sends while the new one is on its way is dropped with the old page', async () => {
  const page = await opened();
  await sends(page, '/api/late?takes=5000', 100);
  await page.goto(`${base}/b?takes=400`);
  await settled(page, { timeout: 2000 });
});

test('a call of the new page is waited for', async () => {
  const page = await opened();
  await page.goto(`${base}/b`);
  await sends(page, '/api/slow?takes=1500');
  await wait(200);
  const from = Date.now();
  await settled(page, { timeout: 4000 });
  assert.ok(Date.now() - from > 1000, 'it did not wait for the answer');
});

// The code of a page of the app is a script of its own, asked for when that page is opened (association_docs#167).
test('a script the page is still fetching is waited for', async () => {
  const page = await opened();
  await page.evaluate(() => void import('/chunk.js?takes=1500'));
  await wait(200);
  const from = Date.now();
  await settled(page, { timeout: 4000 });
  assert.ok(Date.now() - from > 1000, 'it did not wait for the script');
});

test('a script the old page asks for while the new one is on its way is dropped with the old page', async () => {
  const page = await opened();
  await page.evaluate(() => void setTimeout(() => import('/late.js?takes=5000'), 100));
  await page.goto(`${base}/b?takes=400`);
  await settled(page, { timeout: 2000 });
});

test('a script the browser kept holds nothing', async () => {
  const page = await opened();
  const tag = () => page.evaluate(() => new Promise((done) => document.head.append(Object.assign(document.createElement('script'), { src: '/kept.js?kept', onload: () => done() }))));
  await tag();
  await tag();
  await page.reload();
  await tag();
  await page.evaluate(() => import('/kept.js?kept').then(() => {}));
  await settled(page, { timeout: 2000 });
});

test('a service worker, and the scripts of a page it has taken, hold nothing', async () => {
  const page = await opened();
  await page.evaluate(async () => {
    const taken = new Promise((done) => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true }));
    await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    await taken;
  });
  await settled(page, { timeout: 2000 });
  await page.evaluate(() => Promise.all([import('/made.js'), import('/passed.js')]).then(() => {}));
  await settled(page, { timeout: 2000 });
  await page.reload();
  await page.evaluate(() => Promise.all([import('/made.js'), import('/kept.js?kept')]).then(() => {}));
  await settled(page, { timeout: 2000 });
});

test('a web worker holds nothing', async () => {
  const page = await opened();
  await page.evaluate(() => new Promise((done) => ((window.w = new Worker('/w.js')), setTimeout(done, 300))));
  await settled(page, { timeout: 2000 });
});

test('a script of a frame that is taken away holds nothing', async () => {
  const page = await opened();
  await page.evaluate(() => {
    const frame = Object.assign(document.createElement('iframe'), { srcdoc: '<script src="/stuck.js?takes=9000"></script>' });
    document.body.append(frame);
    setTimeout(() => frame.remove(), 500);
  });
  await wait(200);
  await settled(page, { timeout: 2000 });
});

test('a change of the address inside one page drops nothing', async () => {
  const page = await opened();
  await sends(page, '/api/slow?takes=1500');
  await wait(200);
  await page.evaluate(() => history.pushState(null, '', '/c'));
  const from = Date.now();
  await settled(page, { timeout: 4000 });
  assert.ok(Date.now() - from > 800, 'it did not wait for the answer');
});

test('a page that never arrives takes no call away from the one that stays', async () => {
  const page = await opened();
  await page.goto(`${base}/nothing`).catch(() => {});
  await sends(page, '/api/slow?takes=1500');
  await wait(200);
  await page.evaluate(() => history.pushState(null, '', '/c'));
  const from = Date.now();
  await settled(page, { timeout: 4000 });
  assert.ok(Date.now() - from > 800, 'it did not wait for the answer');
});

test('a call without an answer is still named', async () => {
  const page = await opened();
  await sends(page, '/api/stuck?takes=9000');
  await wait(200);
  await assert.rejects(settled(page, { timeout: 1000 }), /still loading after 1 s: GET \/api\/stuck/);
});

test('a script that never comes is named too', async () => {
  const page = await opened();
  await page.evaluate(() => void import('/stuck.js?takes=9000'));
  await wait(200);
  await assert.rejects(settled(page, { timeout: 1000 }), /still loading after 1 s: GET \/stuck\.js/);
});

/** A date field just put on the page (`src/app/ui/field`): its wrapper stands at once, its input `after` ms later. */
async function dateField(afterMs) {
  const page = await browser.newPage();
  await page.setContent('<ams-field data-testid="day"></ams-field>');
  await page.evaluate((ms) => {
    const put = () => (document.querySelector('ams-field').innerHTML = '<label for="d">آخر يوم</label><ams-date-input><input id="d" data-date="date"></ams-date-input>');
    if (ms === 0) put();
    else if (ms) setTimeout(put, ms);
  }, afterMs);
  return page;
}

test('a date is typed into a field whose input comes a moment after its wrapper', async () => {
  const page = await dateField(600);
  await fillDate(page.getByTestId('day'), '2026-12-31', { timeout: 4000 });
  assert.equal(await page.locator('#d').inputValue(), '31/12/2026');
});

test('a date is typed into the input itself, there or on its way, and emptied', async () => {
  for (const afterMs of [0, 600]) {
    const page = await dateField(afterMs);
    const input = page.getByLabel('آخر يوم', { exact: true });
    await fillDate(input, '2026-12-31', { timeout: 4000 });
    assert.equal(await input.inputValue(), '31/12/2026');
    await fillDate(input, '');
    assert.equal(await input.inputValue(), '');
  }
});

test('a date field without an input is named', async () => {
  const page = await dateField(null);
  await assert.rejects(fillDate(page.getByTestId('day'), '2026-12-31', { timeout: 500 }), /no date input .*day/);
});
