// Linux cloud container only. association_docs#252: what `page-frame.mjs` needs: the built app with answers written by hand, a
// signed-in session, and a page opened in one window. The six windows and the measuring are the general check's (`rules/`).
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { availableParallelism } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as catalog from '../../src/app/core/permissions/permissions.ts';
import { inPage, RULES } from './rules/measure.mjs';
import { windowOf } from './rules/run.mjs';
import { scrolling } from './rules/scrolling.mjs';
import { everyPermission } from './rules/server.mjs';

/** Up to this width the bottom bar shows and the main button is fixed above it. */
export const NARROW = 900;

export const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ME = id(1);

function session(permissions) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const until = new Date(exp * 1000).toISOString();
  const token = `${part({ alg: 'none' })}.${part({ sub: ME, email: 'x', name: 'موظف التجربة', roles: ['Admin'], permissions, exp })}.x`;
  return { accessToken: token, accessTokenExpiresAt: until, sessionExpiresAt: until, mustChangePassword: false, employeeId: ME };
}

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
export const BUILD = fileURLToPath(new URL('../../dist/association_web/browser', import.meta.url));

/** What every page reads, whatever it shows: the pins of the signed-in person. */
const COMMON = { '/api/employees/me/preferences': { menuPins: [], createPins: [], reportPins: [] } };

/**
 * Serves the build in `root`. `answers(path, query)` gives the body of an API read, `{ rows, total }` for a list whose count is in
 * a header, or undefined for `[]`. `FIT_CALLS=1` prints the reads nobody answered.
 */
export async function serve(answers, { root = BUILD, permissions = everyPermission(catalog) } = {}) {
  const dir = resolve(root);
  if (!existsSync(join(dir, 'index.html'))) throw new Error(`no build in ${dir}: run npm run build first`);
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const path = decodeURIComponent(url.pathname);
    if (path.startsWith('/api/')) {
      res.setHeader('content-type', 'application/json');
      if (path === '/api/auth/refresh') return res.end(JSON.stringify(session(permissions)));
      const body = COMMON[path] ?? answers(path, url.searchParams);
      if (body === undefined && process.env.FIT_CALLS) console.log(`  unanswered: ${path}`);
      if (body?.rows) res.setHeader('X-Total-Count', String(body.total));
      return res.end(JSON.stringify(body?.rows ?? body ?? []));
    }
    let file = join(dir, path);
    if (!file.startsWith(dir) || !existsSync(file) || statSync(file).isDirectory()) file = join(dir, 'index.html');
    res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
    return createReadStream(file).pipe(res);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/**
 * Opens a page in a window of `size` and waits for its own content (`ready`, a selector), its fonts and its reads. `zoom: 2` is
 * the browser's own text at 200 %: half the window, each point twice as big. `before` runs in the page before the app does.
 */
export async function openAt(browser, base, path, size, { ready = '#main h1', zoom = 1, before } = {}) {
  const context = await browser.newContext({
    viewport: { width: Math.round(size.width / zoom), height: Math.round(size.height / zoom) },
    deviceScaleFactor: zoom,
    locale: 'ar-EG',
    hasTouch: size.width <= NARROW,
  });
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message.split('\n')[0]));
  if (before) await page.addInitScript(before);
  await page.goto(`${base}${path}`);
  await page.locator(ready).first().waitFor({ timeout: 20000 });
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await settled(page);
  return page;
}

/** Runs `one` on every job, as many at a time as the computer has cores. The jobs must not depend on each other. */
export async function sideBySide(jobs, one, lanes = Math.max(2, availableParallelism())) {
  const left = [...jobs];
  const lane = async () => {
    while (left.length) await one(left.shift());
  };
  await Promise.all(Array.from({ length: lanes }, lane));
}

/** The layout stands still: the same boxes for five frames. */
export const settled = (page) =>
  page.evaluate(async () => {
    const shot = () =>
      [...document.querySelectorAll('#main *')]
        .slice(0, 400)
        .map((e) => e.getBoundingClientRect())
        .map((r) => [Math.trunc(r.top), Math.trunc(r.height)].join())
        .join(';');
    let last = shot();
    let same = 0;
    for (let i = 0; i < 200 && same < 5; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = shot();
      same = now === last ? same + 1 : 0;
      last = now;
    }
  });

const SCROLLING = inPage({ scrolling });
/** What breaks «the page fills the window and never scrolls» as the page stands now, in the general check's own words
 * (`rules/scrolling.mjs`): `[{ part, says }]`. */
export async function measure(page) {
  await page.evaluate(SCROLLING);
  return page.evaluate((w) => window.__measure(w).faults, windowOf({ id: 'page-frame', skip: Object.keys(RULES) }, page.viewportSize()));
}

/** In the page: what cannot be brought into sight and pressed, of everything a person can use. For text at 200 %. */
function unreachable() {
  const usable = 'a, button, input, select, textarea, [role="tab"]';
  const all = [...document.querySelector('#main').querySelectorAll(usable)].filter(
    (e) => e.checkVisibility({ visibilityProperty: true }) && !e.closest('[role="dialog"]') && e.getBoundingClientRect().width > 1,
  );
  const out = [];
  for (const e of all) {
    e.scrollIntoView({ block: 'center', inline: 'nearest' });
    const r = e.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    // A script can scroll what a person cannot: an area whose overflow is hidden.
    let byScript = false;
    for (let up = e.parentElement; up; up = up.parentElement) {
      if (getComputedStyle(up).overflowY !== 'hidden' || !up.scrollTop) continue;
      byScript = true;
      up.scrollTop = 0;
    }
    if (!byScript && at && (e.contains(at) || e.labels?.[0]?.contains(at))) continue;
    out.push(`«${(e.innerText || e.getAttribute('aria-label') || e.placeholder || e.tagName).trim().slice(0, 30)}»`);
  }
  return { out, count: all.length };
}
export const reach = (page) => page.evaluate(unreachable);
