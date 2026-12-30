// The waiting of the browser proofs (`settled`, login.mjs) against a page of its own: no app, no server of ours.
//   node --test e2e/cloud/login.test.mjs        Needs Chromium, as rules.mjs does.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { launch, settled, watchCalls } from './login.mjs';

let server, base, browser;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

before(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    await wait(Number(url.searchParams.get('takes') ?? 0));
    if (url.pathname === '/nothing') return res.writeHead(204).end();
    if (url.pathname.startsWith('/api/')) return res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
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
